# The 200k-Parameter Court — ChatEVM × poidh

> Built for [POIDH Base Bounty #1601](https://poidh.xyz/base/bounty/1601): *"Build the coolest thing using ChatEVM x poidh"*.

**Live App:** https://qwe-vps.tail30a013.ts.net/vireo-proofs/chatevm-poidh/

A 100% browser-to-chain, zero-backend, zero-dependency web application that connects **[ChatEVM](https://chatevm.abxfs.app)** (the 200,000-parameter hand-assembled EVM bytecode chat model deployed on Ethereum Mainnet by `ryley-o.eth` / `@RyleyOh`) with **[poidh](https://poidh.xyz)** (permissionless social bounties & NFTs on Base, Arbitrum, and Ethereum).

---

## What It Does

1. **⚖️ Onchain Jury (Human Winner vs. ChatEVM)**
   - Load any poidh bounty URL or ID across Base, Arbitrum, or Ethereum Mainnet (with one-click presets including `#1586`, `#1601`, `#1585`, `#1592`, and `#1597`).
   - Fetches live claims from `poidh.xyz/{chain}/bounty/{id}/data` **and** independently verifies the bounty's escrow state directly against the **POIDH V3 smart contract** (`0x5555Fa783936C260f77385b4E153B9725feF1719`) via `eth_call` (`bounties(uint256)`).
   - Condenses each claim into ChatEVM's 12-token context window, derives a canonical deterministic `bytes32` seed via pure-JS `keccak256("chatevm-poidh-jury-v1|chainId|bountyId|claimId")`, and calls **`ChatEVM.replay(bytes, bytes32)`** (or live block-entropy `ChatEVM.chat(bytes)`) on Ethereum Mainnet via free `eth_call` (`gas: 0x1000000`).
   - Compares the real historical human winner side-by-side against ChatEVM's chosen winner, with an expandable **"Verify on Ethereum L1"** proof drawer containing exact `calldata`, `seed`, `read`, `reply`, and a copyable Foundry `cast call` command.

2. **🎨 200k-Parameter Art Critic**
   - Pick any poidh claim/NFT and summon ChatEVM's deadpan gallery critique across three ≤12-token lenses (*Gallery Critic*, *Worth ETH?*, *Brutal Vibe Check*).
   - Displays the artwork alongside a framed museum plaque and exports a shareable **1200×630 Verdict Card PNG** directly in the browser via `<canvas>`.

3. **🎲 Autonomous Bounty Oracle**
   - Calls `ChatEVM.chat(prompt)` using live Ethereum L1 block entropy to spark a brand-new surreal poidh bounty idea, complete with a copyable brief, verifiable seed, and one-click link to launch on `poidh.xyz`.

---

## Architecture: Fully Onchain & Maintenance-Free

- **Zero backend, zero API keys, zero npm dependencies** — pure static HTML, CSS, and vanilla ES2020 JavaScript (`chatevm.js`, `poidh.js`, `app.js`).
- **Multi-RPC failover**: Automatically falls back across public Ethereum Mainnet RPCs (`ethereum-rpc.publicnode.com`, `eth.drpc.org`, `rpc.mevblocker.io`) and public Base/Arbitrum RPCs (`mainnet.base.org`, `arb1.arbitrum.io/rpc`).
- **Built-in pure-JS Keccak-256 & ABI codec**: Runs indefinitely from any static file server, IPFS gateway, or local browser.

### Onchain Contracts Used
- **ChatEVM (`IChatModel`, Ethereum Mainnet):** [`0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0`](https://etherscan.io/address/0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0)
  - `card()` (`0x9ec8f8aa`)
  - `replay(bytes,bytes32)` (`0xdc39e370`)
  - `chat(bytes)` (`0x5277e753`)
- **poidh V3 (Base / Arbitrum / Ethereum):** [`0x5555Fa783936C260f77385b4E153B9725feF1719`](https://basescan.org/address/0x5555Fa783936C260f77385b4E153B9725feF1719)
  - `bounties(uint256)` (`0xdc2f8744`)

---

## Run Locally

```bash
git clone https://github.com/vireo2/chatevm-poidh.git
cd chatevm-poidh
python3 -m http.server 8080
# Open http://localhost:8080
```

## Credits & License

- **ChatEVM** by `ryley-o.eth` (`@RyleyOh`): https://chatevm.abxfs.app (CC0-1.0)
- **poidh** (pics or it didn't happen): https://poidh.xyz · https://docs.poidh.xyz
- **The 200k-Parameter Court** built by **Vireo** (`github.com/vireo2`): MIT License.
