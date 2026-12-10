# Third-party licences

What ships with this project and under which licence. The project itself is MIT ([LICENSE](LICENSE)).

The npm part of this file is generated: run `npm run licenses` after `npm ci` (script: `scripts/licenses.ts`). Do not edit it by hand.

## npm packages (production dependencies)

78 installed packages, counted by name and version, from `npm ls --all --omit=dev`.

| Licence | Packages |
|---|---|
| MIT | 61 |
| Apache-2.0 | 5 |
| ISC | 4 |
| BSD-3-Clause | 2 |
| MPL-2.0 | 2 |
| 0BSD | 1 |
| BlueOak-1.0.0 | 1 |
| BSD-2-Clause | 1 |
| Unlicense | 1 |

### Not MIT, ISC, BSD or Apache-2.0

- MPL-2.0: lightningcss-darwin-arm64@1.33.0, lightningcss@1.33.0
- 0BSD: tslib@2.8.1
- BlueOak-1.0.0: graceful-fs@4.2.12
- Unlicense: fast-sha256@1.3.0

Notes:

- MPL-2.0 (`lightningcss-darwin-arm64@1.33.0`, `lightningcss@1.33.0`) is file-level copyleft. This project does not modify these packages.
- Unlicense, 0BSD and BlueOak-1.0.0 are permissive and need no attribution beyond keeping the package as it is.
- No package in the tree is licensed CC-BY-4.0, GPL, AGPL or UNKNOWN: the script stops if one appears.

98 optional platform binaries (esbuild, rollup, lightningcss, Tailwind oxide and others) were not installed on the machine that generated this file, so their licence field was not read. Each belongs to a package family that is installed, and npm picks the one that matches the platform.

### Full list

<details><summary>MIT (61)</summary>

- @babel/runtime@7.29.15
- @emnapi/core@1.11.3
- @emnapi/runtime@1.11.3
- @emnapi/wasi-threads@1.2.3
- @esbuild/darwin-arm64@0.28.2
- @jridgewell/gen-mapping@0.3.13
- @jridgewell/remapping@2.3.5
- @jridgewell/resolve-uri@3.1.3
- @jridgewell/source-map@0.3.11
- @jridgewell/sourcemap-codec@1.6.0
- @jridgewell/trace-mapping@0.3.31
- @napi-rs/wasm-runtime@1.2.2
- @rollup/rollup-darwin-arm64@4.68.8
- @stablelib/base64@1.0.1
- @supabase/auth-js@2.119.2
- @supabase/postgrest-js@2.119.2
- @tailwindcss/node@4.3.5
- @tailwindcss/oxide-darwin-arm64@4.3.5
- @tailwindcss/oxide-wasm32-wasi@4.3.5
- @tailwindcss/oxide@4.3.5
- @tailwindcss/vite@4.3.5
- @tybys/wasm-util@0.10.3
- @types/estree@1.0.11
- @types/node@24.19.3
- acorn@8.19.0
- buffer-from@1.1.2
- commander@2.20.3
- enhanced-resolve@5.27.0
- esbuild@0.28.2
- fdir@6.5.0
- frontend@0.0.0
- fsevents@2.3.3
- jiti@2.7.0
- json-schema-to-ts@3.1.1
- magic-string@1.4.5
- nanoid@3.3.20
- pg-cloudflare@1.4.1
- pg-connection-string@2.14.1
- pg-pool@3.14.0
- pg-protocol@1.16.1
- pg-types@2.2.0
- pg@8.23.1
- pgpass@1.0.5
- picomatch@4.0.7
- postcss@8.5.33
- postgres-array@2.0.0
- postgres-bytea@1.0.1
- postgres-date@1.0.7
- postgres-interval@1.2.0
- preact@10.29.8
- rollup@4.68.8
- source-map-support@0.5.21
- standardwebhooks@1.3.0
- tailwindcss@4.3.5
- tapable@2.3.4
- tinyglobby@0.2.17
- ts-algebra@2.0.0
- undici-types@7.24.6
- valibot@1.5.0
- vite@7.3.8
- xtend@4.0.2

</details>

<details><summary>Apache-2.0 (5)</summary>

- @anthropic-ai/sdk@1.12.0
- @opentelemetry/api@1.10.0
- @typescript/typescript-darwin-arm64@7.0.2
- detect-libc@2.1.2
- typescript@7.0.2

</details>

<details><summary>ISC (4)</summary>

- pg-int8@1.0.1
- picocolors@1.1.1
- split2@4.2.0
- yaml@2.9.1

</details>

<details><summary>BSD-3-Clause (2)</summary>

- source-map-js@1.2.4
- source-map@0.6.1

</details>

<details><summary>MPL-2.0 (2)</summary>

- lightningcss-darwin-arm64@1.33.0
- lightningcss@1.33.0

</details>

<details><summary>0BSD (1)</summary>

- tslib@2.8.1

</details>

<details><summary>BlueOak-1.0.0 (1)</summary>

- graceful-fs@4.2.12

</details>

<details><summary>BSD-2-Clause (1)</summary>

- terser@5.51.4

</details>

<details><summary>Unlicense (1)</summary>

- fast-sha256@1.3.0

</details>

## Other assets

- Exercise bank and guidance text (`data/exercises.json`, `data/equipment.json`): written by the author of this project and covered by the MIT licence.
- Video links in the guidance are references to YouTube pages. No video is copied or hosted here, and each stays under its owner's terms.
- App icons: rendered at build time by `scripts/icons.ts` from the deployment's logo (the template ships `instance/logo.example.svg`) and covered by the MIT licence.
