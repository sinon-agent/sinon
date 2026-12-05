# packages/tsconfig

Shared TypeScript config. `base.json` is strict with `noUncheckedIndexedAccess`; `node.json` and
`library.json` add Node types and allow `.ts` import extensions so Node's type stripping can run the
source directly. Next.js apps keep their own `tsconfig.json`.
