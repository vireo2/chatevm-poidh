// poidh.js — Live poidh /data API + direct on-chain POIDH V3 contract reader
// Supports Base (8453), Arbitrum (42161), and Ethereum Mainnet (1)
// MIT License — Vireo (github.com/vireo2/chatevm-poidh)

(function (global) {
  'use strict';

  const POIDH_V3 = '0x5555Fa783936C260f77385b4E153B9725feF1719';
  const ZERO_ADDR = '0x0000000000000000000000000000000000000000';

  const CHAINS = {
    base: {
      name: 'Base',
      chainId: 8453,
      currency: 'ETH',
      explorer: 'https://basescan.org',
      rpcs: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    },
    arbitrum: {
      name: 'Arbitrum',
      chainId: 42161,
      currency: 'ETH',
      explorer: 'https://arbiscan.io',
      rpcs: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'],
    },
    mainnet: {
      name: 'Ethereum',
      chainId: 1,
      currency: 'ETH',
      explorer: 'https://etherscan.io',
      rpcs: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
    },
  };

  // Curated presets showcasing completed historical comparisons + live bounties
  const PRESETS = [
    {
      chain: 'base',
      id: 1586,
      tag: 'COMPLETED · 32 CLAIMS',
      label: '#1586 Scam-Proof Game',
      hint: 'Featured in the #1601 brief — compare real human winner vs. ChatEVM!',
    },
    {
      chain: 'base',
      id: 1601,
      tag: 'LIVE · META',
      label: '#1601 ChatEVM × poidh',
      hint: 'This very bounty! Let ChatEVM judge its own creators.',
    },
    {
      chain: 'base',
      id: 1585,
      tag: 'LIVE · WEB APPS',
      label: '#1585 Nostalgia Machine',
      hint: '27+ creative internet time-machine submissions.',
    },
    {
      chain: 'base',
      id: 1592,
      tag: 'LIVE · WRAPPED',
      label: '#1592 poidh Wrapped 2026',
      hint: 'Multiplayer bounty for poidh year-in-review apps.',
    },
    {
      chain: 'base',
      id: 1597,
      tag: 'LIVE · MANGA ART',
      label: '#1597 MWA Manga Panel',
      hint: 'Great for the 200k-Param Art Critic mode.',
    },
  ];

  // Parse either a full poidh URL or "chain/id" or numeric id
  function parseBountyInput(input, fallbackChain = 'base') {
    const s = String(input || '').trim();
    const urlMatch = s.match(/poidh\.xyz\/(base|arbitrum|mainnet|ethereum)\/bounty\/(\d+)/i);
    if (urlMatch) {
      const ch = urlMatch[1].toLowerCase() === 'ethereum' ? 'mainnet' : urlMatch[1].toLowerCase();
      return { chain: ch, id: Number(urlMatch[2]) };
    }
    const slashMatch = s.match(/^(base|arbitrum|mainnet)\s*[:/#\s]\s*(\d+)$/i);
    if (slashMatch) {
      return { chain: slashMatch[1].toLowerCase(), id: Number(slashMatch[2]) };
    }
    const numMatch = s.match(/^#?(\d+)$/);
    if (numMatch) {
      return { chain: fallbackChain, id: Number(numMatch[1]) };
    }
    throw new Error('Enter a poidh bounty URL (e.g. https://poidh.xyz/base/bounty/1586) or bounty ID.');
  }

  async function fetchBountyData(chain, id) {
    const url = `https://poidh.xyz/${chain}/bounty/${id}/data`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`poidh /data returned HTTP ${res.status} for ${chain}/${id}`);
    const data = await res.json();
    return { data, url };
  }

  // Direct on-chain verification against POIDH V3 contract: bounties(uint256)
  // Selector for bounties(uint256): keccak256("bounties(uint256)")[0..4] = 0xdc2f8744
  async function verifyBountyOnChain(chain, onChainId) {
    const cfg = CHAINS[chain];
    if (!cfg || onChainId === null || onChainId === undefined) return null;
    const selector = '0xdc2f8744';
    const calldata = selector + BigInt(onChainId).toString(16).padStart(64, '0');

    for (const rpc of cfg.rpcs) {
      try {
        const res = await fetch(rpc, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_call',
            params: [{ to: POIDH_V3, data: calldata }, 'latest'],
          }),
        });
        if (!res.ok) continue;
        const json = await res.json();
        if (!json.result || json.result.length < 2 + 7 * 64) continue;
        const h = json.result;
        const word = (i) => h.slice(2 + i * 64, 2 + (i + 1) * 64);
        const idVal = BigInt('0x' + word(0));
        const issuer = '0x' + word(1).slice(24);
        const amountWei = BigInt('0x' + word(4));
        const claimer = '0x' + word(5).slice(24);
        const createdAt = Number(BigInt('0x' + word(6)));
        return {
          verified: true,
          contract: POIDH_V3,
          chainName: cfg.name,
          rpc,
          onChainId: Number(idVal),
          issuer,
          amountEth: Number(amountWei) / 1e18,
          amountWei: amountWei.toString(),
          claimer,
          isResolvedOnChain: claimer.toLowerCase() !== ZERO_ADDR,
          createdAt,
        };
      } catch (_) {
        // try next RPC
      }
    }
    return { verified: false, contract: POIDH_V3, chainName: cfg.name };
  }

  function formatEth(weiStr) {
    try {
      const val = Number(BigInt(weiStr)) / 1e18;
      if (val === 0) return '0 ETH';
      if (val < 0.0001) return `${val.toFixed(6)} ETH`;
      return `${val.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} ETH`;
    } catch (_) {
      return '—';
    }
  }

  function shortAddr(addr) {
    if (!addr || addr.length < 10) return addr || '—';
    return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  }

  global.PoidhClient = {
    POIDH_V3,
    ZERO_ADDR,
    CHAINS,
    PRESETS,
    parseBountyInput,
    fetchBountyData,
    verifyBountyOnChain,
    formatEth,
    shortAddr,
  };
})(window);
