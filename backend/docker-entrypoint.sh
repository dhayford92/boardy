#!/bin/sh
# Apply pending Aerich migrations, then hand off to the CMD (uvicorn).
set -e
aerich upgrade
exec "$@"
