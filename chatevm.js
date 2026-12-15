// chatevm.js — Zero-dependency Ethereum L1 client for ChatEVM (IChatModel)
// Contract: 0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0 (Ethereum Mainnet)
// Original ChatEVM by ryley-o.eth (@RyleyOh) — https://chatevm.abxfs.app (CC0-1.0)
// MIT License — Vireo (github.com/vireo2/chatevm-poidh)

(function (global) {
  'use strict';

  const CHATEVM_ADDRESS = '0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0';
  const CALL_GAS = '0x1000000'; // 16,777,216 gas (2^24) — safe ceiling for ChatEVM eth_call
  const DEFAULT_ETH_RPCS = [
    'https://ethereum-rpc.publicnode.com',
    'https://eth.drpc.org',
    'https://rpc.mevblocker.io',
  ];

  const SEL = {
    chat: '0x5277e753',   // chat(bytes) -> (bytes read, bytes reply, bytes32 seed)
    replay: '0xdc39e370', // replay(bytes, bytes32) -> (bytes read, bytes reply, bytes32 seed)
    card: '0x9ec8f8aa',   // card() -> string
  };

  // --- Minimal pure-JS Keccak-256 (for deterministic bytes32 seeds without external libs) ---
  const KECCAK_RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
  ];
  const KECCAK_ROTC = [
    1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
  ];
  const KECCAK_PILN = [
    10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
  ];
  const MASK64 = 0xffffffffffffffffn;
  const rotl64 = (x, s) => ((x << BigInt(s)) | (x >> BigInt(64 - s))) & MASK64;

  function keccak256Hex(input) {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : Uint8Array.from(input);
    const rate = 136; // 1088 bits
    const st = new Array(25).fill(0n);

    // Pad with Keccak domain 0x01 ... 0x80
    const padLen = rate - (bytes.length % rate);
    const padded = new Uint8Array(bytes.length + padLen);
    padded.set(bytes);
    padded[bytes.length] ^= 0x01;
    padded[padded.length - 1] ^= 0x80;

    for (let offset = 0; offset < padded.length; offset += rate) {
      for (let i = 0; i < rate / 8; i++) {
        let lane = 0n;
        for (let b = 0; b < 8; b++) {
          lane |= BigInt(padded[offset + i * 8 + b]) << BigInt(8 * b);
        }
        st[i] ^= lane;
      }
      // Keccak-f[1600]
      for (let r = 0; r < 24; r++) {
        const bc = new Array(5);
        for (let i = 0; i < 5; i++) {
          bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
        }
        for (let i = 0; i < 5; i++) {
          const t = bc[(i + 4) % 5] ^ rotl64(bc[(i + 1) % 5], 1);
          for (let j = 0; j < 25; j += 5) st[j + i] ^= t;
        }
        let t = st[1];
        for (let i = 0; i < 24; i++) {
          const j = KECCAK_PILN[i];
          bc[0] = st[j];
          st[j] = rotl64(t, KECCAK_ROTC[i]);
          t = bc[0];
        }
        for (let j = 0; j < 25; j += 5) {
          for (let i = 0; i < 5; i++) bc[i] = st[j + i];
          for (let i = 0; i < 5; i++) {
            st[j + i] ^= (~bc[(i + 1) % 5] & MASK64) & bc[(i + 2) % 5];
          }
        }
        st[0] ^= KECCAK_RC[r];
      }
    }

    let out = '0x';
    for (let i = 0; i < 4; i++) {
      let lane = st[i];
      for (let b = 0; b < 8; b++) {
        out += Number((lane >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0');
      }
    }
    return out;
  }

  // --- Minimal ABI helpers ---
  const hexPad64 = (n) => BigInt(n).toString(16).padStart(64, '0');
  const bytesToHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const hexToBytes = (h) => {
    const clean = h.replace(/^0x/, '');
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  };
  const padBytesHex = (b) => bytesToHex(b) + '00'.repeat((32 - (b.length % 32)) % 32);

  function encChat(prompt) {
    const b = new TextEncoder().encode(prompt);
    return SEL.chat + hexPad64(32) + hexPad64(b.length) + padBytesHex(b);
  }

  function encReplay(prompt, seedHex) {
    const b = new TextEncoder().encode(prompt);
    const s = String(seedHex).replace(/^0x/, '').padStart(64, '0');
    return SEL.replay + hexPad64(64) + s + hexPad64(b.length) + padBytesHex(b);
  }

  function word(h, i) {
    return h.slice(2 + i * 64, 2 + (i + 1) * 64);
  }

  function readUint(h, i = 0) {
    return BigInt('0x' + (word(h, i) || '0'));
  }

  function decBytes(h, byteOff) {
    const s = 2 + byteOff * 2;
    const len = Number(BigInt('0x' + h.slice(s, s + 64)));
    return hexToBytes(h.slice(s + 64, s + 64 + len * 2));
  }

  function decString(h, byteOff) {
    return new TextDecoder('utf-8', { fatal: false }).decode(decBytes(h, byteOff));
  }

  function decAnswer(h) {
    const base = Number(readUint(h, 0));
    const at = (i) => Number(BigInt('0x' + h.slice(2 + (base + 32 * i) * 2, 2 + (base + 32 * i + 32) * 2)));
    return {
      read: decString(h, base + at(0)),
      reply: decString(h, base + at(1)),
      seed: '0x' + h.slice(2 + (base + 64) * 2, 2 + (base + 96) * 2),
    };
  }

  // --- Multi-RPC eth_call with failover ---
  async function ethCall(data, opts = {}) {
    const rpcs = opts.rpc ? [opts.rpc, ...DEFAULT_ETH_RPCS] : DEFAULT_ETH_RPCS;
    const to = opts.to || CHATEVM_ADDRESS;
    const gas = opts.gas || CALL_GAS;
    let lastErr = null;

    for (const rpc of rpcs) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 25000);
        const res = await fetch(rpc, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_call',
            params: [{ to, data, gas }, 'latest'],
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json.error) throw new Error(json.error.message || JSON.stringify(json.error));
        if (!json.result || json.result === '0x') throw new Error('Empty eth_call result');
        return { result: json.result, rpc };
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(`All Ethereum RPCs failed: ${lastErr ? lastErr.message : 'unknown'}`);
  }

  async function getModelCard(opts = {}) {
    const { result, rpc } = await ethCall(SEL.card, { ...opts, gas: '0x100000' });
    const off = Number(readUint(result, 0));
    const cardJson = JSON.parse(decString(result, off));
    return { card: cardJson, rpc };
  }

  async function replay(prompt, seedHex, opts = {}) {
    const t0 = performance.now();
    let cur = String(prompt || 'rate this').trim();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const calldata = encReplay(cur, seedHex);
        const { result, rpc } = await ethCall(calldata, opts);
        const ans = decAnswer(result);
        return {
          ...ans,
          prompt: cur,
          calldata,
          rpc,
          elapsedMs: Math.round(performance.now() - t0),
          mode: 'replay',
        };
      } catch (err) {
        if (String(err.message).toLowerCase().includes('too long') && cur.length > 8) {
          cur = cur.slice(0, Math.max(8, Math.floor(cur.length * 0.72))).trim();
          continue;
        }
        throw err;
      }
    }
    throw new Error('Prompt exceeds ChatEVM 12-token limit');
  }

  async function chat(prompt, opts = {}) {
    const t0 = performance.now();
    let cur = String(prompt || 'fun idea?').trim();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const calldata = encChat(cur);
        const { result, rpc } = await ethCall(calldata, opts);
        const ans = decAnswer(result);
        return {
          ...ans,
          prompt: cur,
          calldata,
          rpc,
          elapsedMs: Math.round(performance.now() - t0),
          mode: 'chat',
        };
      } catch (err) {
        if (String(err.message).toLowerCase().includes('too long') && cur.length > 8) {
          cur = cur.slice(0, Math.max(8, Math.floor(cur.length * 0.72))).trim();
          continue;
        }
        throw err;
      }
    }
    throw new Error('Prompt exceeds ChatEVM 12-token limit');
  }

  function deterministicSeed(namespace, chainId, bountyId, claimId, extra = '') {
    return keccak256Hex(`${namespace}|${chainId}|${bountyId}|${claimId}|${extra}`);
  }

  // Build reproducible CLI proof commands
  function buildCastCommand(calldata) {
    return `cast call ${CHATEVM_ADDRESS} ${calldata} --gas-limit 16777216 --rpc-url https://ethereum-rpc.publicnode.com`;
  }

  function buildCurlCommand(calldata) {
    return `curl -s https://ethereum-rpc.publicnode.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"${CHATEVM_ADDRESS}","data":"${calldata}","gas":"0x1000000"},"latest"]}'`;
  }

  // Deterministic transparent scoring of ChatEVM's verbatim on-chain reply
  // (No external LLM! Strictly lexical signal + deterministic tie-breaker from reply hash)
  const POS_WORDS = [
    'good', 'great', 'best', 'cool', 'nice', 'interesting', 'yes', 'love', 'like', 'real',
    'true', 'smart', 'win', 'winner', 'strong', 'fun', 'beautiful', 'worth', 'right', 'fine',
    'glad', 'happy', 'bright', 'clever', 'clear', 'solid', 'amazing', 'wonderful', 'magic',
  ];
  const NEG_WORDS = [
    'no', 'not', 'never', 'bad', 'worst', 'wrong', 'boring', 'nothing', 'hard', 'fail',
    'lost', 'strange', 'weird', 'cold', 'dark', 'empty', 'tired', 'sorry', 'cannot', 'dont',
    "don't", 'cant', "can't", 'little', 'small', 'sad', 'doubt', 'unclear',
  ];

  function scoreReply(reply, seedHex) {
    const text = (reply || '').toLowerCase();
    const tokens = text.match(/[a-z']+/g) || [];
    let posHits = [];
    let negHits = [];
    for (const w of tokens) {
      if (POS_WORDS.includes(w)) posHits.push(w);
      if (NEG_WORDS.includes(w)) negHits.push(w);
    }
    // Base 50 + lexical sentiment + richness + deterministic micro-tie-breaker from reply hash
    const hashHex = keccak256Hex(`${reply}|${seedHex}`);
    const tieMicro = (parseInt(hashHex.slice(2, 6), 16) % 900) / 100; // 0.00 .. 8.99
    const lengthBonus = Math.min(12, tokens.length * 1.1);
    const sentiment = posHits.length * 9 - negHits.length * 5;
    const raw = 50 + sentiment + lengthBonus + tieMicro;
    const score = Math.max(12, Math.min(99.9, Math.round(raw * 10) / 10));

    let stance = 'DELIBERATING';
    if (score >= 72) stance = 'FAVORED';
    else if (score >= 58) stance = 'INTRIGUED';
    else if (score >= 45) stance = 'SKEPTICAL';
    else stance = 'DISMISSED';

    return {
      score,
      stance,
      posHits: [...new Set(posHits)],
      negHits: [...new Set(negHits)],
      wordCount: tokens.length,
      tieBreaker: Math.round(tieMicro * 100) / 100,
    };
  }

  // Condense a claim title into <= 12 BPE tokens for ChatEVM's 512-vocab window (lowercase = fewer tokens)
  function fitPrompt(prefix, rawTitle, maxWords = 3) {
    const cleaned = String(rawTitle || 'this')
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = cleaned.split(' ').filter(Boolean).slice(0, maxWords).join(' ');
    return `${prefix} ${words || 'this'}`.trim().slice(0, 26);
  }

  global.ChatEVM = {
    ADDRESS: CHATEVM_ADDRESS,
    CALL_GAS,
    DEFAULT_ETH_RPCS,
    keccak256Hex,
    encChat,
    encReplay,
    getModelCard,
    replay,
    chat,
    deterministicSeed,
    buildCastCommand,
    buildCurlCommand,
    scoreReply,
    fitPrompt,
  };
})(window);
