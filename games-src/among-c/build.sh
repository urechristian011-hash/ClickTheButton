#!/bin/sh
# Rebuilds the Among C WebAssembly module (freestanding C, no libc). Needs clang with the wasm32 target + wasm-ld.
set -e
cd "$(dirname "$0")"
clang-18 --target=wasm32 -O2 -nostdlib -ffreestanding -fno-builtin -Wl,--no-entry -Wl,--export-dynamic -o ../../public/games/among-c/among.wasm among.c
