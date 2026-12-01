"""
Comment threads: create / reply / resolve / move, edit and delete rules, per-role permissions,
and the `comments.changed` WebSocket event.
"""
import uuid

from src.services.realtime import yprotocol
from tests.helpers import BOARDS, register
from tests.test_realtime import ORIGIN, YClient, _board, _ticket

CORE = "/core/api/v1/client"
SHARE = f"{CORE}/share-links"
ANCHOR = {"x": 120.5, "y": -40}


def _guest(client, owner, board_id, role: str) -> dict:
    """A new user who joined the board through a share link with `role`."""
    guest = register(client)
    link = client.post(f"{BOARDS}/{board_id}/share-links", headers=owner["headers"],
                       json={"role": role}).json()
    res = client.post(f"{SHARE}/{link['url'].rsplit('/', 1)[1]}/join", headers=guest["headers"])
    assert res.status_code == 200, res.text
    return guest


def _thread(client, headers, board_id, body="First!", anchor=ANCHOR):
    res = client.post(f"{BOARDS}/{board_id}/threads", headers=headers,
                      json={"anchor": anchor, "body": body})
    assert res.status_code == 201, res.text
    return res.json()


def _list(client, headers, board_id, status="open"):
    res = client.get(f"{BOARDS}/{board_id}/threads", headers=headers, params={"status": status})
    assert res.status_code == 200, res.text
    return res.json()["data"]


def test_thread_lifecycle(client, outbox):
    owner = register(client, name="Owner One")
    board_id = _board(client, owner)
    anchor = {"x": 10, "y": 20, "layer_id": str(uuid.uuid4()), "dx": 4, "dy": 5}
    thread = _thread(client, owner["headers"], board_id, "  Check this  ", anchor)
    assert thread["anchor"] == anchor
    assert thread["created_by"]["full_name"] == "Owner One"
    assert [c["body"] for c in thread["comments"]] == ["Check this"]  # stripped
    assert thread["comments"][0]["can_edit"] and thread["comments"][0]["can_delete"]

    reply = client.post(f"{CORE}/threads/{thread['id']}/comments", headers=owner["headers"],
                        json={"body": "Reply"})
    assert reply.status_code == 201 and len(reply.json()["comments"]) == 2

    moved = client.patch(f"{CORE}/threads/{thread['id']}", headers=owner["headers"],
                         json={"anchor": {"x": 1, "y": 2}})
    assert moved.json()["anchor"] == {"x": 1, "y": 2, "layer_id": None, "dx": None, "dy": None}

    resolved = client.patch(f"{CORE}/threads/{thread['id']}", headers=owner["headers"],
                            json={"resolved": True}).json()
    assert resolved["resolved_at"] and resolved["resolved_by"]["full_name"] == "Owner One"
    assert _list(client, owner["headers"], board_id) == []
    assert [t["id"] for t in _list(client, owner["headers"], board_id, "resolved")] == [thread["id"]]
    assert len(_list(client, owner["headers"], board_id, "all")) == 1

    reopened = client.patch(f"{CORE}/threads/{thread['id']}", headers=owner["headers"],
                            json={"resolved": False}).json()
    assert reopened["resolved_at"] is None and reopened["resolved_by"] is None

    first_id = thread["comments"][0]["id"]
    edited = client.patch(f"{CORE}/comments/{first_id}", headers=owner["headers"],
                          json={"body": "Check this, please"}).json()
    assert edited["comments"][0]["body"] == "Check this, please" and edited["comments"][0]["edited_at"]

    # Deleting comments: the last one takes the thread with it.
    assert client.delete(f"{CORE}/comments/{first_id}", headers=owner["headers"]).json()["message"] \
        == "Comment deleted"
    last = reply.json()["comments"][1]["id"]
    assert client.delete(f"{CORE}/comments/{last}", headers=owner["headers"]).json()["message"] \
        == "Thread deleted"
    assert _list(client, owner["headers"], board_id, "all") == []
    assert client.patch(f"{CORE}/threads/{thread['id']}", headers=owner["headers"],
                        json={"resolved": True}).status_code == 404


def test_validation(client, outbox):
    owner = register(client)
    board_id = _board(client, owner)
    bad = [
        {"anchor": ANCHOR, "body": "   "},                                   # empty after strip
        {"anchor": ANCHOR, "body": "x" * 5001},                               # too long
        {"anchor": {"x": 1}, "body": "hi"},                                   # no y
        {"anchor": {"x": 1, "y": 1, "layer_id": "abc"}, "body": "hi"},        # layer without offset
        {"anchor": {"x": 1e9, "y": 1}, "body": "hi"},                         # out of range
    ]
    for payload in bad:
        assert client.post(f"{BOARDS}/{board_id}/threads", headers=owner["headers"],
                           json=payload).status_code == 422, payload


def test_roles(client, outbox):
    owner = register(client)
    board_id = _board(client, owner)
    viewer = _guest(client, owner, board_id, "viewer")
    commenter = _guest(client, owner, board_id, "commenter")
    outsider = register(client)
    thread = _thread(client, owner["headers"], board_id)
    owner_comment = thread["comments"][0]["id"]

    # Viewers read but can't write; outsiders see nothing (404, not 403).
    seen = _list(client, viewer["headers"], board_id)[0]["comments"][0]
    assert not seen["can_edit"] and not seen["can_delete"]
    assert client.post(f"{BOARDS}/{board_id}/threads", headers=viewer["headers"],
                       json={"anchor": ANCHOR, "body": "hi"}).status_code == 403
    assert client.post(f"{CORE}/threads/{thread['id']}/comments", headers=viewer["headers"],
                       json={"body": "hi"}).status_code == 403
    assert client.get(f"{BOARDS}/{board_id}/threads", headers=outsider["headers"]).status_code == 404
    assert client.post(f"{CORE}/threads/{thread['id']}/comments", headers=outsider["headers"],
                       json={"body": "hi"}).status_code == 404

    # Commenters comment, resolve, and manage only their own comments.
    mine = client.post(f"{CORE}/threads/{thread['id']}/comments", headers=commenter["headers"],
                       json={"body": "From a commenter"}).json()["comments"][1]
    assert mine["can_edit"] and mine["can_delete"]
    assert client.patch(f"{CORE}/threads/{thread['id']}", headers=commenter["headers"],
                        json={"resolved": True}).status_code == 200
    assert client.patch(f"{CORE}/comments/{owner_comment}", headers=commenter["headers"],
                        json={"body": "hijack"}).status_code == 403
    assert client.delete(f"{CORE}/comments/{owner_comment}", headers=commenter["headers"]).status_code == 403

    # Editors can delete anyone's comment but not edit it.
    assert client.patch(f"{CORE}/comments/{mine['id']}", headers=owner["headers"],
                        json={"body": "hijack"}).status_code == 403
    assert client.delete(f"{CORE}/comments/{mine['id']}", headers=owner["headers"]).status_code == 200


def test_open_sockets_hear_comments_changed(client, outbox):
    owner = register(client)
    board_id = _board(client, owner)
    viewer = _guest(client, owner, board_id, "viewer")
    ticket = _ticket(client, viewer["headers"], board_id)["ticket"]
    event = bytes([yprotocol.MESSAGE_COMMENTS_CHANGED])
    with client.websocket_connect(f"{BOARDS}/{board_id}/ws?ticket={ticket}", headers=ORIGIN) as ws:
        listener = YClient(ws).handshake()
        thread = _thread(client, owner["headers"], board_id)
        assert listener.receive_until(lambda m: m == event) == event
        client.patch(f"{CORE}/threads/{thread['id']}", headers=owner["headers"], json={"resolved": True})
        assert listener.receive_until(lambda m: m == event) == event
