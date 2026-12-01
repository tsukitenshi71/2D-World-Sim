#!/bin/bash
# Renders every SpriteKiln spec (characters + creatures). Needs `pip install spritekiln` (see art/README.md).
cd "$(dirname "$0")"
ls characters/*/*.yaml creatures/*/*.yaml | xargs -P 4 -I{} sh -c 'spritekiln render {} > /dev/null 2>&1 && echo done {} || echo FAILED {}'
