// app.js — Interactive controller for The 200k-Parameter Court (ChatEVM × poidh)
// MIT License — Vireo (github.com/vireo2/chatevm-poidh)

(function () {
  'use strict';

  const state = {
    chain: 'base',
    bountyId: 1586,
    bounty: null,
    onchain: null,
    verdicts: new Map(), // claimId -> { ans, evalInfo, prompt }
    runningJury: false,
    abortJury: false,
    callsCount: 0,
    lastCritic: null,
    lastOracle: null,
  };

  const $ = (id) => document.getElementById(id);

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bumpCalls(n = 1) {
    state.callsCount += n;
    $('gasStats').textContent = `${state.callsCount} eth_call${state.callsCount === 1 ? '' : 's'} · ~${state.callsCount * 10}M EVM gas simulated ($0.00 cost)`;
  }

  function renderProofDrawer(ans, label = '▸ Verify on Ethereum L1') {
    const castCmd = ChatEVM.buildCastCommand(ans.calldata);
    return `
      <details class="proof-drawer">
        <summary>${label} (${ans.elapsedMs}ms via ${escHtml(new URL(ans.rpc).host)})</summary>
        <div class="proof-pre">contract: ${ChatEVM.ADDRESS} (Ethereum Mainnet)
mode:     ${ans.mode}()
prompt:   ${JSON.stringify(ans.prompt)}
read:     ${JSON.stringify(ans.read)}
reply:    ${JSON.stringify(ans.reply)}
seed:     ${ans.seed}

# Reproduce independently with Foundry cast:
${castCmd}</div>
      </details>
    `;
  }

  // --- Boot: Read ChatEVM.card() live from Ethereum Mainnet ---
  async function initModelCard() {
    try {
      const { card, rpc } = await ChatEVM.getModelCard();
      $('ethDot').classList.add('live');
      $('ethStatus').textContent = `Ethereum Mainnet Connected (${new URL(rpc).host}) · ChatEVM v${card.version || '1'}`;
      $('cardState').textContent = 'LIVE ON L1';
      if (card.model) {
        $('specParams').textContent = Number(card.model.parameters || 200000).toLocaleString();
        $('specArch').textContent = `${card.model.layers || 4}L · ${card.model.width || 64}W · ${card.model.weights || 'int4'}`;
      }
      if (card.maxPromptTokens) {
        $('specWindow').textContent = `${card.maxPromptTokens} tokens`;
      }
      if (card.gas && card.gas.typical) {
        $('specGas').textContent = `~${Math.round(card.gas.typical / 1e6)}M (eth_call)`;
      }
    } catch (err) {
      $('ethDot').classList.add('err');
      $('ethStatus').textContent = `Ethereum RPC warning: ${err.message}`;
      $('cardState').textContent = 'RPC RETRY';
    }
  }

  // --- Presets ---
  function initPresets() {
    const bar = $('presetBar');
    bar.innerHTML = '';
    PoidhClient.PRESETS.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn' + (p.chain === state.chain && p.id === state.bountyId ? ' active' : '');
      btn.textContent = `${p.label} · ${p.tag}`;
      btn.title = p.hint;
      btn.addEventListener('click', () => {
        $('chainSelect').value = p.chain;
        $('bountyInput').value = `https://poidh.xyz/${p.chain}/bounty/${p.id}`;
        loadBounty(p.chain, p.id);
      });
      bar.appendChild(btn);
    });
  }

  function highlightActivePreset() {
    const buttons = $('presetBar').querySelectorAll('.preset-btn');
    PoidhClient.PRESETS.forEach((p, idx) => {
      if (buttons[idx]) {
        buttons[idx].classList.toggle('active', p.chain === state.chain && p.id === state.bountyId);
      }
    });
  }

  // --- Mode Tabs ---
  function initTabs() {
    const tabs = document.querySelectorAll('.tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.mode;
        tabs.forEach((t) => {
          const on = t.dataset.mode === mode;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        $('modeJury').classList.toggle('hidden', mode !== 'jury');
        $('modeCritic').classList.toggle('hidden', mode !== 'critic');
        $('modeOracle').classList.toggle('hidden', mode !== 'oracle');
      });
    });
  }

  // --- Load a poidh Bounty + Verify Onchain ---
  async function loadBounty(chain, id, autoDemo = false) {
    state.abortJury = true;
    state.runningJury = false;
    state.chain = chain;
    state.bountyId = id;
    state.verdicts.clear();
    highlightActivePreset();

    $('loaderStatus').className = 'status-line';
    $('loaderStatus').textContent = `Fetching https://poidh.xyz/${chain}/bounty/${id}/data …`;
    $('bountyTitle').textContent = `Loading ${chain} bounty #${id}…`;
    $('bountyDesc').textContent = '';
    $('bountyMeta').innerHTML = '';
    $('onchainVerifyLine').textContent = '';
    $('claimsGrid').innerHTML = '';
    $('vsGrid').classList.add('hidden');

    try {
      const { data, url } = await PoidhClient.fetchBountyData(chain, id);
      state.bounty = data;
      const claims = Array.isArray(data.claims) ? data.claims : [];
      $('loaderStatus').textContent = `Loaded ${claims.length} claim${claims.length === 1 ? '' : 's'} from ${url}`;

      renderBountyHeader(data);
      renderClaimsGrid();
      populateCriticSelector();
      renderVsBanner();

      // Direct on-chain verification against POIDH V3 contract
      $('onchainVerifyLine').textContent = `Verifying onChainId #${data.onChainId} directly on POIDH V3 (${PoidhClient.POIDH_V3})…`;
      PoidhClient.verifyBountyOnChain(chain, data.onChainId).then((oc) => {
        state.onchain = oc;
        if (oc && oc.verified) {
          const statusStr = oc.isResolvedOnChain
            ? `RESOLVED on-chain → claimer ${PoidhClient.shortAddr(oc.claimer)}`
            : `OPEN on-chain escrow (${oc.amountEth.toFixed(4)} ETH)`;
          $('onchainVerifyLine').innerHTML =
            `<span style="color:var(--emerald)">✓ POIDH V3 Contract Verified (${escHtml(oc.chainName)} via ${escHtml(new URL(oc.rpc).host)}):</span> ` +
            `onChainId #${oc.onChainId} · ${statusStr} · issuer ${PoidhClient.shortAddr(oc.issuer)}`;
        } else {
          $('onchainVerifyLine').textContent = `POIDH V3 direct RPC check skipped or unavailable on ${chain}; using poidh /data snapshot.`;
        }
      });

      // On first boot, automatically run 1 live Ethereum L1 ChatEVM verdict on the first/winning claim
      // so visitors immediately witness real on-chain EVM inference in action!
      if (autoDemo && claims.length > 0) {
        const featured = claims.find((c) => c.isAccepted) || claims[0];
        await judgeSingleClaim(featured);
      }
    } catch (err) {
      $('loaderStatus').className = 'status-line err';
      $('loaderStatus').textContent = `Failed to load bounty: ${err.message}`;
      $('bountyTitle').textContent = 'Could not load bounty';
    }
  }

  function renderBountyHeader(b) {
    const claims = b.claims || [];
    const ethStr = PoidhClient.formatEth(b.amount || '0');
    const usdStr = b.priceUsd ? ` (~$${Number(b.priceUsd).toFixed(2)})` : '';
    $('bountyTitle').innerHTML = `${escHtml(b.title)} <a href="${escHtml(b.url)}" target="_blank" rel="noopener" style="font-size:13px;font-family:var(--mono);font-weight:400;">#${b.id} ↗</a>`;
    $('bountyDesc').textContent = (b.description || '').replace(/\s+/g, ' ').slice(0, 260) + ((b.description || '').length > 260 ? '…' : '');
    $('bountyMeta').innerHTML = `
      <span class="badge gold">${escHtml(ethStr + usdStr)}</span>
      <span class="badge">${escHtml(b.statusLabel || b.status || 'Open')}</span>
      <span class="badge">${claims.length} claims</span>
      <span class="badge">${b.isMultiplayer ? 'Multiplayer' : 'Solo'}</span>
    `;
  }

  function getClaimsToShow() {
    const claims = (state.bounty && state.bounty.claims) ? [...state.bounty.claims] : [];
    // Put accepted winner first if present, then sort by claimId asc
    claims.sort((a, b) => (b.isAccepted ? 1 : 0) - (a.isAccepted ? 1 : 0) || a.claimId - b.claimId);
    return claims;
  }

  function getTopEvmVerdict() {
    let best = null;
    for (const [claimId, entry] of state.verdicts.entries()) {
      if (!best || entry.evalInfo.score > best.evalInfo.score) {
        best = { claimId, ...entry };
      }
    }
    return best;
  }

  function renderVsBanner() {
    const b = state.bounty;
    if (!b) return;
    const hasHuman = Boolean(b.winningClaim);
    const bestEvm = getTopEvmVerdict();
    if (!hasHuman && !bestEvm) {
      $('vsGrid').classList.add('hidden');
      return;
    }
    $('vsGrid').classList.remove('hidden');

    if (hasHuman) {
      const w = b.winningClaim;
      $('humanStatusTag').textContent = `CLAIM #${w.claimId}`;
      $('humanWinnerBody').innerHTML = `
        <strong style="font-size:16px;">${escHtml(w.title || 'Winning Claim')}</strong>
        <div style="font-family:var(--mono);font-size:12px;color:var(--text-mute);margin:4px 0 8px;">
          by ${escHtml((w.winner && (w.winner.name || PoidhClient.shortAddr(w.winner.address))) || 'winner')}
        </div>
        <div style="font-size:13px;color:var(--text-dim);">
          ${escHtml((w.description || '').slice(0, 150))}${(w.description || '').length > 150 ? '…' : ''}
        </div>
      `;
    } else {
      $('humanStatusTag').textContent = 'IN PROGRESS';
      $('humanWinnerBody').innerHTML = `
        <strong style="font-size:15px;">No human winner chosen yet</strong>
        <p style="font-size:13px;color:var(--text-dim);margin:6px 0 0;">
          This bounty is still accepting claims or awaiting a vote. ChatEVM's on-chain jury can still deliberate live!
        </p>
      `;
    }

    if (bestEvm) {
      const claim = (b.claims || []).find((c) => c.claimId === bestEvm.claimId);
      const agreed = hasHuman && b.winningClaim.claimId === bestEvm.claimId;
      $('evmStatusTag').textContent = `SCORE ${bestEvm.evalInfo.score} · ${agreed ? 'AGREES WITH HUMANS!' : 'CHATEVM PICK'}`;
      $('evmWinnerBody').innerHTML = `
        <strong style="font-size:16px;">${escHtml(claim ? claim.title : `Claim #${bestEvm.claimId}`)}</strong>
        <div class="quote-box">"${escHtml(bestEvm.ans.reply)}"</div>
        <div style="font-family:var(--mono);font-size:11.5px;color:var(--text-mute);">
          Stance: <span style="color:var(--gold)">${bestEvm.evalInfo.stance}</span> ·
          Prompt read: "${escHtml(bestEvm.ans.read)}" ·
          Judged ${state.verdicts.size}/${(b.claims || []).length} claims
        </div>
      `;
    } else {
      $('evmStatusTag').textContent = 'AWAITING JURY';
      $('evmWinnerBody').innerHTML = `
        <strong style="font-size:15px;">Click "Summon ChatEVM Jury" below</strong>
        <p style="font-size:13px;color:var(--text-dim);margin:6px 0 0;">
          Each claim is sent via live <code>eth_call</code> to ChatEVM on Ethereum Mainnet with a canonical deterministic seed.
        </p>
      `;
    }
  }

  function renderClaimsGrid() {
    const grid = $('claimsGrid');
    const claims = getClaimsToShow();
    const bestEvm = getTopEvmVerdict();

    if (claims.length === 0) {
      grid.innerHTML = `
        <div class="panel" style="grid-column:1/-1;">
          <h3 style="margin-top:0;">No claims submitted on this bounty yet!</h3>
          <p style="color:var(--text-dim);margin-bottom:0;">
            This bounty is fresh and open. Switch to <strong>🎨 Art Critic</strong> or <strong>🎲 Bounty Oracle</strong>, or load <strong>#1586 Scam-Proof Game</strong> (32 claims) to watch ChatEVM judge a full completed bounty!
          </p>
        </div>
      `;
      return;
    }

    grid.innerHTML = claims.map((c) => {
      const v = state.verdicts.get(c.claimId);
      const isEvmWin = bestEvm && bestEvm.claimId === c.claimId;
      const cardCls = isEvmWin ? 'claim-card winner-evm' : (c.isAccepted ? 'claim-card winner-human' : 'claim-card');
      const author = c.issuerName || PoidhClient.shortAddr(c.issuerAddress);

      let verdictHtml = '';
      if (v) {
        verdictHtml = `
          <div class="verdict-box">
            <div style="color:var(--text-mute);font-size:10.5px;">PROMPT READ (≤12 TOKENS): "${escHtml(v.ans.read)}"</div>
            <div class="verdict-reply">"${escHtml(v.ans.reply)}"</div>
            <div class="verdict-score-row">
              <span>STANCE: <strong style="color:var(--gold)">${v.evalInfo.stance}</strong></span>
              <span>SCORE: <strong style="color:var(--emerald)">${v.evalInfo.score}</strong></span>
            </div>
            ${renderProofDrawer(v.ans)}
          </div>
        `;
      } else {
        verdictHtml = `
          <div style="margin-top:auto;display:flex;gap:8px;padding-top:8px;">
            <button type="button" class="btn btn-sm btn-emerald judge-one-btn" data-claim-id="${c.claimId}">⚖ Judge on ETH L1</button>
            <button type="button" class="btn btn-sm critic-one-btn" data-claim-id="${c.claimId}">◈ Critique</button>
          </div>
        `;
      }

      return `
        <article class="${cardCls}">
          <div class="claim-media">
            ${c.uri ? `<img src="${escHtml(c.uri)}" alt="${escHtml(c.title)}" loading="lazy" onerror="this.style.display='none'">` : ''}
            <div class="claim-tags">
              <span class="tag-chip">#${c.claimId}</span>
              <span style="display:flex;gap:5px;">
                ${c.isAccepted ? '<span class="tag-chip cyan">HUMAN WINNER</span>' : ''}
                ${isEvmWin ? '<span class="tag-chip gold">CHATEVM PICK</span>' : ''}
              </span>
            </div>
          </div>
          <div class="claim-body">
            <h3 class="claim-title">${escHtml(c.title || 'Untitled Claim')}</h3>
            <div class="claim-author">by ${escHtml(author)}</div>
            ${verdictHtml}
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('.judge-one-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cid = Number(btn.dataset.claimId);
        const claim = claims.find((x) => x.claimId === cid);
        if (!claim) return;
        btn.disabled = true;
        btn.textContent = 'Calling ETH L1…';
        await judgeSingleClaim(claim);
      });
    });

    grid.querySelectorAll('.critic-one-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = Number(btn.dataset.claimId);
        $('criticClaimSelect').value = String(cid);
        syncCriticPreview();
        document.querySelector('.tab[data-mode="critic"]').click();
        runCritic();
      });
    });
  }

  async function judgeSingleClaim(claim) {
    const mode = $('entropyMode').value;
    const prompt = ChatEVM.fitPrompt('rate:', claim.title, 3);
    const chainId = (PoidhClient.CHAINS[state.chain] || {}).chainId || 8453;
    const seed = ChatEVM.deterministicSeed('chatevm-poidh-jury-v1', chainId, state.bountyId, claim.claimId);

    const ans = mode === 'chat'
      ? await ChatEVM.chat(prompt)
      : await ChatEVM.replay(prompt, seed);

    bumpCalls(1);
    const evalInfo = ChatEVM.scoreReply(ans.reply, ans.seed);
    state.verdicts.set(claim.claimId, { ans, evalInfo, prompt });
    renderVsBanner();
    renderClaimsGrid();
  }

  async function runJuryBatch() {
    const claims = getClaimsToShow();
    if (claims.length === 0) return;

    const countVal = $('judgeCount').value;
    const limit = countVal === 'all' ? claims.length : Math.min(claims.length, Number(countVal));
    const batch = claims.slice(0, limit);

    state.runningJury = true;
    state.abortJury = false;
    $('runJuryBtn').disabled = true;
    $('stopJuryBtn').classList.remove('hidden');
    $('juryProgressWrap').classList.add('show');
    $('juryProgressBar').style.width = '4%';

    let done = 0;
    for (const claim of batch) {
      if (state.abortJury) break;
      try {
        await judgeSingleClaim(claim);
      } catch (err) {
        $('loaderStatus').className = 'status-line err';
        $('loaderStatus').textContent = `RPC error on claim #${claim.claimId}: ${err.message}`;
      }
      done += 1;
      $('juryProgressBar').style.width = `${Math.round((done / batch.length) * 100)}%`;
    }

    state.runningJury = false;
    $('runJuryBtn').disabled = false;
    $('stopJuryBtn').classList.add('hidden');
    setTimeout(() => {
      if (!state.runningJury) $('juryProgressWrap').classList.remove('show');
    }, 1200);
  }

  // --- Mode 2: 200k-Param Art Critic ---
  function populateCriticSelector() {
    const sel = $('criticClaimSelect');
    const claims = getClaimsToShow();
    sel.innerHTML = '';
    if (claims.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(No claims on this bounty yet — load #1586 or #1597)';
      sel.appendChild(opt);
      return;
    }
    claims.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = String(c.claimId);
      opt.textContent = `#${c.claimId} — ${c.title}${c.isAccepted ? ' ★ WINNER' : ''}`;
      sel.appendChild(opt);
    });
    syncCriticPreview();
  }

  function syncCriticPreview() {
    const cid = Number($('criticClaimSelect').value);
    const claims = getClaimsToShow();
    const claim = claims.find((c) => c.claimId === cid);
    if (!claim) return;
    $('criticTitleLine').textContent = `CLAIM #${claim.claimId} · ${claim.title.toUpperCase()}`;
    if (claim.uri) $('criticImg').src = claim.uri;
  }

  async function runCritic() {
    const cid = Number($('criticClaimSelect').value);
    const claim = getClaimsToShow().find((c) => c.claimId === cid);
    if (!claim) {
      $('criticStatus').className = 'status-line err';
      $('criticStatus').textContent = 'Load a bounty with claims first (e.g. #1586 or #1597).';
      return;
    }
    const lens = $('criticLens').value;
    const prompt = ChatEVM.fitPrompt(lens, claim.title, 3);
    const chainId = (PoidhClient.CHAINS[state.chain] || {}).chainId || 8453;
    const seed = ChatEVM.deterministicSeed('chatevm-poidh-critic-v1', chainId, state.bountyId, claim.claimId, lens);

    $('runCriticBtn').disabled = true;
    $('criticStatus').className = 'status-line';
    $('criticStatus').textContent = `Calling ChatEVM.replay("${prompt}", ${seed.slice(0, 10)}…) on Ethereum Mainnet…`;

    try {
      const ans = await ChatEVM.replay(prompt, seed);
      bumpCalls(1);
      state.lastCritic = { claim, ans, lens };
      $('criticTitleLine').textContent = `CLAIM #${claim.claimId} · ${claim.title.toUpperCase()}`;
      $('criticQuote').textContent = `"${ans.reply}"`;
      $('criticMeta').textContent = `Prompt read: "${ans.read}" · Seed ${ans.seed.slice(0, 14)}… · ETH L1 ChatEVM (${ans.elapsedMs}ms)`;
      $('criticProofBox').innerHTML = renderProofDrawer(ans, '▸ Verify Art Critique on Ethereum L1');
      $('criticStatus').textContent = 'Verified on-chain critique received from Ethereum Mainnet.';
      $('exportCardBtn').disabled = false;
    } catch (err) {
      $('criticStatus').className = 'status-line err';
      $('criticStatus').textContent = `Error: ${err.message}`;
    } finally {
      $('runCriticBtn').disabled = false;
    }
  }

  function exportVerdictCardPng() {
    if (!state.lastCritic) return;
    const { claim, ans } = state.lastCritic;
    const canvas = $('cardCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    // Background
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#0a0d14');
    grad.addColorStop(1, '#141b2d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Frame border
    ctx.strokeStyle = '#f4c95d';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 28, W - 56, H - 56);

    // Header
    ctx.fillStyle = '#38d9a9';
    ctx.font = '600 20px monospace';
    ctx.fillText('THE 200K-PARAMETER COURT · CHATEVM × POIDH', 64, 84);

    ctx.fillStyle = '#95a2bd';
    ctx.font = '400 18px monospace';
    ctx.fillText(`POIDH ${state.chain.toUpperCase()} BOUNTY #${state.bountyId} · CLAIM #${claim.claimId}`, 64, 118);

    // Claim title
    ctx.fillStyle = '#e9eef8';
    ctx.font = '700 34px sans-serif';
    ctx.fillText((claim.title || 'Untitled Claim').slice(0, 46), 64, 185);

    // Quote box
    ctx.fillStyle = '#0b0e15';
    ctx.fillRect(64, 224, W - 128, 210);
    ctx.fillStyle = '#f4c95d';
    ctx.fillRect(64, 224, 8, 210);

    ctx.fillStyle = '#f4c95d';
    ctx.font = '600 30px monospace';
    wrapCanvasText(ctx, `"${ans.reply}"`, 96, 285, W - 185, 44);

    // Proof footer
    ctx.fillStyle = '#95a2bd';
    ctx.font = '400 17px monospace';
    ctx.fillText(`ChatEVM (ETH L1): ${ChatEVM.ADDRESS}`, 64, 495);
    ctx.fillText(`Deterministic Seed: ${ans.seed}`, 64, 526);
    ctx.fillText(`Prompt Read (<=12 tokens): "${ans.read}"`, 64, 557);

    const a = document.createElement('a');
    a.download = `chatevm-poidh-${state.bountyId}-claim-${claim.claimId}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  }

  function wrapCanvasText(ctx, text, x, y, maxW, lineH) {
    const words = text.split(' ');
    let line = '';
    let cy = y;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, cy);
        line = w;
        cy += lineH;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, cy);
  }

  // --- Mode 3: Autonomous Bounty Oracle ---
  async function runOracle() {
    const theme = $('oracleTheme').value;
    const custom = $('oracleCustom').value.trim();
    const prompt = custom ? ChatEVM.fitPrompt(theme, custom, 2) : theme;

    $('runOracleBtn').disabled = true;
    $('oracleStatus').className = 'status-line';
    $('oracleStatus').textContent = `Calling ChatEVM.chat("${prompt}") with live Ethereum L1 block entropy…`;

    try {
      const ans = await ChatEVM.chat(prompt);
      bumpCalls(1);
      const titleText = `ChatEVM Decree: "${ans.reply.slice(0, 68)}${ans.reply.length > 68 ? '…' : ''}"`;
      const briefText =
        `Prompted directly from Ethereum Mainnet ChatEVM (0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0) using live block entropy.\n\n` +
        `• Onchain Spark: "${ans.reply}"\n` +
        `• Challenge: Turn ChatEVM's verbatim on-chain utterance above into a real photo, artwork, meme, or mini-app and submit proof on poidh.\n` +
        `• Verifiable Seed: ${ans.seed}\n` +
        `• Generated via The 200k-Parameter Court (ChatEVM × poidh)`;

      state.lastOracle = { titleText, briefText, ans };
      $('oracleSeedLine').textContent = `seed: ${ans.seed.slice(0, 18)}… (${ans.elapsedMs}ms)`;
      $('oracleTitle').textContent = titleText;
      $('oracleRawQuote').textContent = `ChatEVM replied on Ethereum L1: "${ans.reply}"`;
      $('oracleBrief').textContent = briefText;
      $('oracleProofBox').innerHTML = renderProofDrawer(ans, '▸ Verify Oracle Seed on Ethereum L1');
      $('oracleResult').classList.remove('hidden');
      $('oracleStatus').textContent = 'Fresh bounty sparked from live Ethereum L1 entropy.';
    } catch (err) {
      $('oracleStatus').className = 'status-line err';
      $('oracleStatus').textContent = `Error: ${err.message}`;
    } finally {
      $('runOracleBtn').disabled = false;
    }
  }

  // --- Wire Events ---
  function init() {
    initPresets();
    initTabs();
    initModelCard();

    $('bountyForm').addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const parsed = PoidhClient.parseBountyInput($('bountyInput').value, $('chainSelect').value);
        $('chainSelect').value = parsed.chain;
        loadBounty(parsed.chain, parsed.id);
      } catch (err) {
        $('loaderStatus').className = 'status-line err';
        $('loaderStatus').textContent = err.message;
      }
    });

    $('runJuryBtn').addEventListener('click', runJuryBatch);
    $('stopJuryBtn').addEventListener('click', () => { state.abortJury = true; });
    $('criticClaimSelect').addEventListener('change', syncCriticPreview);
    $('runCriticBtn').addEventListener('click', runCritic);
    $('exportCardBtn').addEventListener('click', exportVerdictCardPng);
    $('runOracleBtn').addEventListener('click', runOracle);
    $('copyOracleBtn').addEventListener('click', async () => {
      if (!state.lastOracle) return;
      try {
        await navigator.clipboard.writeText(`${state.lastOracle.titleText}\n\n${state.lastOracle.briefText}`);
        $('copyOracleBtn').textContent = 'Copied ✓';
        setTimeout(() => { $('copyOracleBtn').textContent = 'Copy Bounty Brief'; }, 1600);
      } catch (_) {}
    });

    // Boot with #1586 (featured in POIDH #1601 brief!) and auto-run 1 live ETH L1 ChatEVM verdict
    loadBounty('base', 1586, true);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
