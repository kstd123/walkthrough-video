#!/bin/sh
set -eu
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
cd "$here"
exec sh "$here/skill/bin/walkthrough" --install-skill "$@"
