"use client";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createInvites } from "@/lib/actions/workspaces";
import { queryKeys } from "@/lib/constants/query-keys";
import type { Invite, Workspace } from "@/lib/models";
import { inviteFormSchema, type InviteFormInput } from "@/lib/schemas/workspaces";

const FORM_ID = "invite-form";

export default function InviteDialog({ workspace, open, onOpenChange }: { workspace: Workspace; open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<Invite[] | null>(null);
  const form = useForm<InviteFormInput>({ resolver: zodResolver(inviteFormSchema), defaultValues: { emails: "", role: "member" } });

  const mutation = useMutation({
    mutationFn: (data: InviteFormInput) => createInvites(workspace.id, data),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.invites(workspace.id) });
      if (result.data.length === 0) toast.info("Everyone you listed is already a member");
      setCreated(result.data);
    },
  });

  const close = (o: boolean) => {
    if (mutation.isPending) return;
    onOpenChange(o);
    if (!o) {
      setCreated(null);
      form.reset();
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite people to {workspace.name}</DialogTitle>
          <DialogDescription>
            {created ? "Invitations sent. You can also share these links directly; each works once." : "We'll email each person an invitation link."}
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto">
            {created.map((invite) => (
              <InviteLinkRow key={invite.id} invite={invite} />
            ))}
          </ul>
        ) : (
          <form id={FORM_ID} onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
            <FieldGroup>
              <Controller
                control={form.control}
                name="emails"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel>Emails</FieldLabel>
                    <Textarea {...field} rows={3} placeholder="ada@example.com, grace@example.com" disabled={mutation.isPending} aria-invalid={fieldState.invalid} />
                    {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="role"
                render={({ field }) => (
                  <Field>
                    <FieldLabel>Role</FieldLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={mutation.isPending}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="member">Member: create and edit boards</SelectItem>
                        <SelectItem value="admin">Admin: also manage members and invites</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              />
            </FieldGroup>
          </form>
        )}

        <DialogFooter>
          {created ? (
            <Button onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => close(false)} disabled={mutation.isPending}>
                Cancel
              </Button>
              <Button type="submit" form={FORM_ID} disabled={mutation.isPending}>
                {mutation.isPending ? "Sending..." : "Send invitations"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteLinkRow({ invite }: { invite: Invite }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!invite.invite_url) return;
    try {
      await navigator.clipboard.writeText(invite.invite_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy the link");
    }
  };
  return (
    <li className="flex flex-col gap-1">
      <span className="text-sm font-medium">{invite.email}</span>
      <div className="flex gap-2">
        <Input readOnly value={invite.invite_url ?? ""} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" variant="outline" size="icon" onClick={copy} aria-label={`Copy invite link for ${invite.email}`}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
    </li>
  );
}
