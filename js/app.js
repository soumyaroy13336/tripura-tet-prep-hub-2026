(() => {
  const STATE_KEY = "tet_prep_hub_state_v2";
  const state = loadState();
  const subjectCache = {};

  let INDEX = null;
  let ACTIVE_SUBJ = null;
  let paperFilter = "ALL";
  let notesFilter = "all";
  let hideAnswers = false;
  let fcDeck = [];
  let fcIndex = 0;
  let quizQuestions = [];
  let quizIndex = 0;
  let quizScore = 0;
  let quizWrong = [];
  let quizTimerId = null;
  let quizSecondsLeft = 0;
  let deferredPrompt = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { theme: "light", subjects: {} };
  }

  function getSubjState(sid) {
    if (!state.subjects[sid]) {
      state.subjects[sid] = { bookmarks: [], mastered: [], lastQuiz: null };
    }
    return state.subjects[sid];
  }

  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  // Theme
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    document.getElementById("themeToggle").textContent = t === "dark" ? "☀️" : "🌙";
  }

  document.getElementById("themeToggle").addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme(state.theme);
    saveState();
  });

  // PWA Install
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    document.getElementById("installBtn").classList.remove("hidden");
  });

  document.getElementById("installBtn").addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    document.getElementById("installBtn").classList.add("hidden");
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // Navigation: Dashboard <-> Subject
  function showDashboard() {
    stopQuizTimer();
    ACTIVE_SUBJ = null;
    document.getElementById("dashboardView").classList.remove("hidden");
    document.getElementById("subjectView").classList.add("hidden");
    document.getElementById("subjectNav").classList.add("hidden");
    document.getElementById("backDashBtn").classList.add("hidden");
    document.getElementById("headerTitle").textContent = "Tripura TET Prep Hub";
    document.getElementById("headerSubtitle").textContent = "Asiatic Institute • Multi-Subject Exam Portal 2026";
    renderDashboard();
  }

  document.getElementById("backDashBtn").addEventListener("click", (e) => {
    e.preventDefault();
    showDashboard();
  });
  document.getElementById("brandHome").addEventListener("click", (e) => {
    e.preventDefault();
    showDashboard();
  });

  // Dashboard Rendering
  function renderDashboard() {
    if (!INDEX) return;
    let totalMastered = 0;
    let totalBookmarks = 0;
    INDEX.subjects.forEach((s) => {
      const ss = getSubjState(s.id);
      totalMastered += ss.mastered.length;
      totalBookmarks += ss.bookmarks.length;
    });

    const pct = INDEX.totalQuestions ? Math.round((totalMastered / INDEX.totalQuestions) * 100) : 0;
    document.getElementById("dashTotalQ").textContent = INDEX.totalQuestions.toLocaleString();
    document.getElementById("dashSubjectsCount").textContent = INDEX.subjects.length;
    document.getElementById("dashMasteredPct").textContent = `${pct}%`;
    document.getElementById("dashTotalBookmarks").textContent = totalBookmarks;

    const grid = document.getElementById("subjectsGrid");
    const list = INDEX.subjects.filter((s) => {
      if (paperFilter === "ALL") return true;
      if (paperFilter === "TET-I") return s.paper === "TET-I" || s.paper === "TET-I / II";
      if (paperFilter === "TET-II") return s.paper === "TET-II" || s.paper === "TET-I / II";
      return true;
    });

    grid.innerHTML = "";
    list.forEach((s) => {
      const ss = getSubjState(s.id);
      const mPct = s.totalQuestions ? Math.round((ss.mastered.length / s.totalQuestions) * 100) : 0;
      const card = document.createElement("article");
      card.className = "subject-card";
      card.style.borderTopColor = s.color;
      card.innerHTML = `
        <div>
          <div class="sc-top">
            <div class="sc-icon">${s.icon}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              <span class="badge-paper">${escapeHtml(s.paper)}</span>
              <span class="badge-mode">${s.mode === "qa" ? "Q&amp;A" : "One-Liners"}</span>
            </div>
          </div>
          <h4 class="sc-title">${escapeHtml(s.name)}</h4>
          <div class="sc-title-bn">${escapeHtml(s.nameBn)}</div>
          <p class="sc-desc">${escapeHtml(s.desc)}</p>
          <div class="sc-meta">
            <span>📚 ${s.partsCount} Chapters</span>
            <span>📝 ${s.totalQuestions.toLocaleString()} Items</span>
            <span>📄 ${s.pages} Pages</span>
          </div>
          <div class="sc-progress-row">
            <div class="sc-progress-lbl">
              <span>Mastery: ${ss.mastered.length}/${s.totalQuestions} (${mPct}%)</span>
              <span>${ss.lastQuiz ? "Quiz: " + ss.lastQuiz : "🔖 " + ss.bookmarks.length}</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${mPct}%;background:${s.color}"></div></div>
          </div>
        </div>
        <div class="sc-actions">
          <button class="btn btn-primary" data-open="notes">📖 Study Notes</button>
          <button class="btn btn-secondary" data-open="flashcards">🃏 Cards</button>
          <button class="btn btn-secondary" data-open="quiz">🎯 Quiz</button>
        </div>
      `;
      card.querySelectorAll("[data-open]").forEach((btn) => {
        btn.addEventListener("click", () => openSubject(s.id, btn.dataset.open));
      });
      grid.appendChild(card);
    });
  }

  document.querySelectorAll(".paper-filters .chip").forEach((ch) => {
    ch.addEventListener("click", () => {
      document.querySelectorAll(".paper-filters .chip").forEach((c) => c.classList.remove("active"));
      ch.classList.add("active");
      paperFilter = ch.dataset.paper;
      renderDashboard();
    });
  });

  // Open Subject
  async function openSubject(sid, initialTab = "notes") {
    if (!subjectCache[sid]) {
      const res = await fetch(`data/${sid}.json`);
      subjectCache[sid] = await res.json();
    }
    ACTIVE_SUBJ = subjectCache[sid];

    document.getElementById("dashboardView").classList.add("hidden");
    document.getElementById("subjectView").classList.remove("hidden");
    document.getElementById("subjectNav").classList.remove("hidden");
    document.getElementById("backDashBtn").classList.remove("hidden");

    document.getElementById("headerTitle").textContent = `${ACTIVE_SUBJ.name} (${ACTIVE_SUBJ.nameBn})`;
    document.getElementById("headerSubtitle").textContent = `${ACTIVE_SUBJ.paper} • ${ACTIVE_SUBJ.totalQuestions.toLocaleString()} Items`;

    document.getElementById("sbIcon").textContent = ACTIVE_SUBJ.icon;
    document.getElementById("sbPaper").textContent = ACTIVE_SUBJ.paper;
    document.getElementById("sbMode").textContent = ACTIVE_SUBJ.mode === "qa" ? "Q & A Format" : "One-Liners + Cloze";
    document.getElementById("sbTitle").textContent = `${ACTIVE_SUBJ.name} — ${ACTIVE_SUBJ.nameBn}`;
    document.getElementById("sbDesc").textContent = ACTIVE_SUBJ.desc;

    // Reset filters
    document.getElementById("searchInput").value = "";
    notesFilter = "all";
    document.querySelectorAll(".chip[data-filter]").forEach((c) => c.classList.toggle("active", c.dataset.filter === "all"));

    const hasStarred = allQuestions().some((q) => q.starred);
    document.getElementById("starredChip").classList.toggle("hidden", !hasStarred);

    populateSubjectSelects();
    updateSubjectStats();
    renderNotes();
    buildFlashcardDeck();
    resetQuizUI();
    switchTab(initialTab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function switchTab(tabName) {
    document.querySelectorAll("#subjectNav .tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
    document.querySelectorAll("#subjectView .tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
    if (tabName === "progress") renderProgressTab();
  }

  document.querySelectorAll("#subjectNav .tab").forEach((t) => {
    t.addEventListener("click", () => switchTab(t.dataset.tab));
  });

  function allQuestions() {
    if (!ACTIVE_SUBJ) return [];
    const list = [];
    for (const p of ACTIVE_SUBJ.parts) {
      for (const q of p.questions) {
        list.push({ ...q, partId: p.id, partTitle: p.title });
      }
    }
    return list;
  }

  function updateSubjectStats() {
    if (!ACTIVE_SUBJ) return;
    const ss = getSubjState(ACTIVE_SUBJ.id);
    document.getElementById("statTotal").textContent = ACTIVE_SUBJ.totalQuestions.toLocaleString();
    document.getElementById("statMastered").textContent = ss.mastered.length;
    document.getElementById("statBookmarks").textContent = ss.bookmarks.length;
    document.getElementById("statQuizBest").textContent = ss.lastQuiz || "—";
  }

  function populateSubjectSelects() {
    const partSelect = document.getElementById("partSelect");
    const fcPartSelect = document.getElementById("fcPartSelect");
    const quizPartSelect = document.getElementById("quizPartSelect");

    partSelect.innerHTML = '<option value="ALL">All Chapters / Parts</option>';
    fcPartSelect.innerHTML = '<option value="ALL">All Chapters</option><option value="BOOKMARKS">🔖 Bookmarked Only</option><option value="UNMASTERED">⏳ Unmastered Only</option>';
    quizPartSelect.innerHTML = '<option value="ALL">All Chapters (Full Syllabus Mix)</option>';

    ACTIVE_SUBJ.parts.forEach((p) => {
      const label = `${p.title} (${p.questions.length})`;
      [partSelect, fcPartSelect, quizPartSelect].forEach((sel) => {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = label;
        sel.appendChild(opt);
      });
    });
    updateSectionSelect();
  }

  function updateSectionSelect() {
    const partId = document.getElementById("partSelect").value;
    const secSelect = document.getElementById("sectionSelect");
    secSelect.innerHTML = '<option value="ALL">All Sections</option>';
    const sections = new Set();
    ACTIVE_SUBJ.parts.forEach((p) => {
      if (partId === "ALL" || p.id === partId) {
        p.questions.forEach((q) => sections.add(q.section));
      }
    });
    sections.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      secSelect.appendChild(opt);
    });
  }

  // Notes
  function renderNotes() {
    if (!ACTIVE_SUBJ) return;
    const query = document.getElementById("searchInput").value.trim().toLowerCase();
    const partId = document.getElementById("partSelect").value;
    const secVal = document.getElementById("sectionSelect").value;
    const ss = getSubjState(ACTIVE_SUBJ.id);
    const bmSet = new Set(ss.bookmarks);
    const msSet = new Set(ss.mastered);

    const filtered = allQuestions().filter((item) => {
      if (partId !== "ALL" && item.partId !== partId) return false;
      if (secVal !== "ALL" && item.section !== secVal) return false;
      if (notesFilter === "starred" && !item.starred) return false;
      if (notesFilter === "bookmarked" && !bmSet.has(item.id)) return false;
      if (notesFilter === "unmastered" && msSet.has(item.id)) return false;
      if (query) {
        const hay = `${item.full} ${item.q} ${item.a} ${item.section} ${item.partTitle}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    document.getElementById("notesMeta").textContent = `Showing ${filtered.length.toLocaleString()} item${filtered.length === 1 ? "" : "s"}`;
    const listEl = document.getElementById("notesList");
    listEl.innerHTML = "";

    if (!filtered.length) {
      listEl.innerHTML = '<div class="controls-card muted">কোনো আইটেম পাওয়া যায়নি। অন্য ফিল্টার বা সার্চ চেষ্টা করুন।</div>';
      return;
    }

    const limit = Math.min(filtered.length, 200);
    let lastSecKey = "";
    const appendChunk = (start, end) => {
      const frag = document.createDocumentFragment();
      for (let i = start; i < end; i++) {
        const item = filtered[i];
        const secKey = `${item.partId}::${item.section}`;
        if (secKey !== lastSecKey) {
          const hdr = document.createElement("div");
          hdr.className = "section-header";
          hdr.textContent = `${item.partTitle} • ${item.section}`;
          frag.appendChild(hdr);
          lastSecKey = secKey;
        }
        frag.appendChild(createQACard(item, bmSet.has(item.id), msSet.has(item.id)));
      }
      listEl.appendChild(frag);
    };

    appendChunk(0, limit);
    if (filtered.length > limit) {
      const moreBtn = document.createElement("button");
      moreBtn.className = "btn btn-secondary btn-lg";
      moreBtn.textContent = `Load remaining ${(filtered.length - limit).toLocaleString()} items...`;
      moreBtn.addEventListener("click", () => {
        moreBtn.remove();
        appendChunk(limit, filtered.length);
      });
      listEl.appendChild(moreBtn);
    }
  }

  function createQACard(item, isBm, isMs) {
    const ss = getSubjState(ACTIVE_SUBJ.id);
    const card = document.createElement("div");
    card.className = "qa-card" + (isMs ? " is-mastered" : "");

    const content = document.createElement("div");
    content.className = "qa-content";

    if (ACTIVE_SUBJ.mode === "qa") {
      content.innerHTML = `
        <div class="qa-q"><span class="qa-num">${escapeHtml(item.num)}.</span> ${escapeHtml(item.q)} ${item.starred ? '<span title="Sir Highlighted">★</span>' : ""}</div>
        <div class="qa-a ${hideAnswers ? "blurred" : ""}">— ${escapeHtml(item.a)}</div>
      `;
      const ansEl = content.querySelector(".qa-a");
      ansEl.addEventListener("click", () => ansEl.classList.remove("blurred"));
    } else {
      // One-Liner mode: show full statement, highlighting the extracted key term (or blurring it if hideAnswers)
      const fullEsc = escapeHtml(item.full);
      const keyEsc = escapeHtml(item.a);
      let bodyHtml = fullEsc;
      if (item.a && item.a !== item.full && fullEsc.includes(keyEsc)) {
        bodyHtml = fullEsc.replace(
          keyEsc,
          `<span class="qa-oneliner-key ${hideAnswers ? "blurred" : ""}">${keyEsc}</span>`
        );
      }
      content.innerHTML = `<div class="qa-q"><span class="qa-num">${escapeHtml(item.num)}.</span> ${bodyHtml}</div>`;
      const keyEl = content.querySelector(".qa-oneliner-key");
      if (keyEl) keyEl.addEventListener("click", () => keyEl.classList.remove("blurred"));
    }

    const actions = document.createElement("div");
    actions.className = "qa-actions";

    const bmBtn = document.createElement("button");
    bmBtn.className = "icon-btn" + (isBm ? " active-bm" : "");
    bmBtn.textContent = "🔖";
    bmBtn.title = "Bookmark";
    bmBtn.addEventListener("click", () => {
      toggleId(ss.bookmarks, item.id);
      bmBtn.classList.toggle("active-bm");
      saveState();
      updateSubjectStats();
    });

    const msBtn = document.createElement("button");
    msBtn.className = "icon-btn" + (isMs ? " active-ms" : "");
    msBtn.textContent = "✓";
    msBtn.title = "Mark Mastered";
    msBtn.addEventListener("click", () => {
      toggleId(ss.mastered, item.id);
      msBtn.classList.toggle("active-ms");
      card.classList.toggle("is-mastered");
      saveState();
      updateSubjectStats();
    });

    actions.appendChild(bmBtn);
    actions.appendChild(msBtn);
    card.appendChild(content);
    card.appendChild(actions);
    return card;
  }

  function toggleId(arr, id) {
    const idx = arr.indexOf(id);
    if (idx === -1) arr.push(id);
    else arr.splice(idx, 1);
  }

  document.getElementById("searchInput").addEventListener("input", renderNotes);
  document.getElementById("partSelect").addEventListener("change", () => {
    updateSectionSelect();
    renderNotes();
  });
  document.getElementById("sectionSelect").addEventListener("change", renderNotes);
  document.querySelectorAll(".chip[data-filter]").forEach((ch) => {
    ch.addEventListener("click", () => {
      document.querySelectorAll(".chip[data-filter]").forEach((c) => c.classList.remove("active"));
      ch.classList.add("active");
      notesFilter = ch.dataset.filter;
      renderNotes();
    });
  });
  document.getElementById("hideAnswersBtn").addEventListener("click", (e) => {
    hideAnswers = !hideAnswers;
    e.currentTarget.classList.toggle("active", hideAnswers);
    renderNotes();
  });

  // Flashcards
  function buildFlashcardDeck() {
    if (!ACTIVE_SUBJ) return;
    const sel = document.getElementById("fcPartSelect").value;
    const ss = getSubjState(ACTIVE_SUBJ.id);
    const bmSet = new Set(ss.bookmarks);
    const msSet = new Set(ss.mastered);
    fcDeck = allQuestions().filter((q) => {
      if (sel === "ALL") return true;
      if (sel === "BOOKMARKS") return bmSet.has(q.id);
      if (sel === "UNMASTERED") return !msSet.has(q.id);
      return q.partId === sel;
    });
    fcIndex = 0;
    renderFlashcard();
  }

  function renderFlashcard() {
    const card = document.getElementById("flashcard");
    card.classList.remove("flipped");
    if (!fcDeck.length) {
      document.getElementById("fcCounter").textContent = "0 / 0";
      document.getElementById("fcSection").textContent = "Empty";
      document.getElementById("fcQuestion").textContent = "এই ফিল্টারে কোনো ফ্ল্যাশকার্ড নেই।";
      document.getElementById("fcAnswer").textContent = "—";
      document.getElementById("fcFull").classList.add("hidden");
      return;
    }
    const item = fcDeck[fcIndex];
    const ss = getSubjState(ACTIVE_SUBJ.id);
    document.getElementById("fcCounter").textContent = `${fcIndex + 1} / ${fcDeck.length}`;
    document.getElementById("fcSection").textContent = `${item.partId} • ${item.section}`;
    document.getElementById("fcQuestion").textContent = `${item.num}. ${item.q}`;
    document.getElementById("fcAnswer").textContent = item.a;
    const fullEl = document.getElementById("fcFull");
    if (ACTIVE_SUBJ.mode !== "qa" && item.full !== item.a) {
      fullEl.textContent = item.full;
      fullEl.classList.remove("hidden");
    } else {
      fullEl.classList.add("hidden");
    }
    document.getElementById("fcBookmarkBtn").textContent = ss.bookmarks.includes(item.id) ? "🔖 Saved" : "🔖 Save";
  }

  document.getElementById("flashcard").addEventListener("click", () => {
    document.getElementById("flashcard").classList.toggle("flipped");
  });
  document.getElementById("fcPartSelect").addEventListener("change", buildFlashcardDeck);
  document.getElementById("fcShuffleBtn").addEventListener("click", () => {
    shuffle(fcDeck);
    fcIndex = 0;
    renderFlashcard();
  });
  document.getElementById("fcPrevBtn").addEventListener("click", () => {
    if (!fcDeck.length) return;
    fcIndex = (fcIndex - 1 + fcDeck.length) % fcDeck.length;
    renderFlashcard();
  });
  document.getElementById("fcNextBtn").addEventListener("click", () => {
    if (!fcDeck.length) return;
    fcIndex = (fcIndex + 1) % fcDeck.length;
    renderFlashcard();
  });
  document.getElementById("fcBookmarkBtn").addEventListener("click", () => {
    if (!fcDeck.length) return;
    const ss = getSubjState(ACTIVE_SUBJ.id);
    toggleId(ss.bookmarks, fcDeck[fcIndex].id);
    saveState();
    updateSubjectStats();
    renderFlashcard();
  });
  document.getElementById("fcMasterBtn").addEventListener("click", () => {
    if (!fcDeck.length) return;
    const ss = getSubjState(ACTIVE_SUBJ.id);
    const id = fcDeck[fcIndex].id;
    if (!ss.mastered.includes(id)) ss.mastered.push(id);
    saveState();
    updateSubjectStats();
    fcIndex = (fcIndex + 1) % fcDeck.length;
    renderFlashcard();
  });

  // Keyboard shortcuts for Flashcards
  document.addEventListener("keydown", (e) => {
    if (!ACTIVE_SUBJ || !document.getElementById("tab-flashcards").classList.contains("active")) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.code === "Space") {
      e.preventDefault();
      document.getElementById("flashcard").classList.toggle("flipped");
    } else if (e.code === "ArrowRight") {
      document.getElementById("fcNextBtn").click();
    } else if (e.code === "ArrowLeft") {
      document.getElementById("fcPrevBtn").click();
    }
  });

  // Quiz
  function stopQuizTimer() {
    if (quizTimerId) {
      clearInterval(quizTimerId);
      quizTimerId = null;
    }
  }

  function resetQuizUI() {
    stopQuizTimer();
    document.getElementById("quizResult").classList.add("hidden");
    document.getElementById("quizActive").classList.add("hidden");
    document.getElementById("quizSetup").classList.remove("hidden");
  }

  function startQuiz() {
    const partId = document.getElementById("quizPartSelect").value;
    const count = parseInt(document.getElementById("quizCountSelect").value, 10);
    const timed = parseInt(document.getElementById("quizTimerSelect").value, 10) === 1;

    const pool = allQuestions().filter((q) => {
      if (partId !== "ALL" && q.partId !== partId) return false;
      return q.a && q.a.length > 1 && q.a.length < 130 && q.q !== q.a;
    });
    if (pool.length < 4) return alert("এই অধ্যায়ে কুইজের জন্য পর্যাপ্ত প্রশ্ন নেই।");

    shuffle(pool);
    const selected = pool.slice(0, Math.min(count, pool.length));
    const allPool = allQuestions().filter((q) => q.a && q.a.length > 1 && q.a.length < 130);

    quizQuestions = selected.map((item) => {
      const samePart = pool.filter((x) => x.a !== item.a);
      const distSource = samePart.length >= 3 ? [...samePart] : allPool.filter((x) => x.a !== item.a);
      shuffle(distSource);
      const distractors = [];
      const seenA = new Set([item.a]);
      for (const d of distSource) {
        if (!seenA.has(d.a)) {
          seenA.add(d.a);
          distractors.push(d.a);
          if (distractors.length === 3) break;
        }
      }
      const opts = [item.a, ...distractors];
      shuffle(opts);
      return { item, options: opts, correct: item.a };
    });

    quizIndex = 0;
    quizScore = 0;
    quizWrong = [];
    document.getElementById("quizSetup").classList.add("hidden");
    document.getElementById("quizResult").classList.add("hidden");
    document.getElementById("quizActive").classList.remove("hidden");

    const timerBadge = document.getElementById("quizTimerBadge");
    stopQuizTimer();
    if (timed) {
      quizSecondsLeft = quizQuestions.length * 60;
      timerBadge.classList.remove("hidden");
      updateTimerDisplay();
      quizTimerId = setInterval(() => {
        quizSecondsLeft--;
        updateTimerDisplay();
        if (quizSecondsLeft <= 0) {
          stopQuizTimer();
          showQuizResult();
        }
      }, 1000);
    } else {
      timerBadge.classList.add("hidden");
    }

    renderQuizQuestion();
  }

  function updateTimerDisplay() {
    const m = Math.floor(quizSecondsLeft / 60);
    const s = quizSecondsLeft % 60;
    document.getElementById("quizTimerBadge").textContent = `⏱️ ${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function renderQuizQuestion() {
    const qObj = quizQuestions[quizIndex];
    const total = quizQuestions.length;
    document.getElementById("quizProgress").textContent = `Question ${quizIndex + 1} / ${total}`;
    document.getElementById("quizScoreLive").textContent = `Score: ${quizScore}`;
    document.getElementById("quizProgressBar").style.width = `${((quizIndex + 1) / total) * 100}%`;
    document.getElementById("quizMeta").textContent = `${qObj.item.partTitle} • ${qObj.item.section}`;
    document.getElementById("quizQuestion").textContent = qObj.item.q;

    const optsEl = document.getElementById("quizOptions");
    const fbEl = document.getElementById("quizFeedback");
    const nextBtn = document.getElementById("quizNextBtn");
    optsEl.innerHTML = "";
    fbEl.classList.add("hidden");
    nextBtn.classList.add("hidden");

    qObj.options.forEach((optText) => {
      const btn = document.createElement("button");
      btn.className = "quiz-opt";
      btn.textContent = optText;
      btn.addEventListener("click", () => {
        document.querySelectorAll(".quiz-opt").forEach((b) => {
          b.disabled = true;
          if (b.textContent === qObj.correct) b.classList.add("correct");
        });
        if (optText === qObj.correct) {
          quizScore++;
          fbEl.textContent = "✓ একদম সঠিক!";
          fbEl.className = "quiz-feedback ok";
        } else {
          btn.classList.add("wrong");
          fbEl.textContent = `✕ ভুল! সঠিক উত্তর: ${qObj.correct}`;
          fbEl.className = "quiz-feedback bad";
          quizWrong.push(qObj);
        }
        document.getElementById("quizScoreLive").textContent = `Score: ${quizScore}`;
        fbEl.classList.remove("hidden");
        nextBtn.classList.remove("hidden");
      });
      optsEl.appendChild(btn);
    });
  }

  document.getElementById("startQuizBtn").addEventListener("click", startQuiz);
  document.getElementById("quizNextBtn").addEventListener("click", () => {
    quizIndex++;
    if (quizIndex < quizQuestions.length) renderQuizQuestion();
    else showQuizResult();
  });

  function showQuizResult() {
    stopQuizTimer();
    document.getElementById("quizActive").classList.add("hidden");
    document.getElementById("quizResult").classList.remove("hidden");
    const total = quizQuestions.length;
    const pct = Math.round((quizScore / total) * 100);
    document.getElementById("resultScore").textContent = `${quizScore} / ${total} (${pct}%)`;
    document.getElementById("resultMsg").textContent =
      pct >= 80 ? "অসাধারণ প্রস্তুতি! 🔥" : pct >= 50 ? "ভালো হয়েছে, আরও রিভিশন করুন! 👍" : "চিন্তা নেই, Study Notes ও Flashcards থেকে আবার পড়ুন! 📚";

    const ss = getSubjState(ACTIVE_SUBJ.id);
    ss.lastQuiz = `${quizScore}/${total}`;
    saveState();
    updateSubjectStats();

    const wrongEl = document.getElementById("wrongReview");
    if (!quizWrong.length) {
      wrongEl.innerHTML = "";
    } else {
      wrongEl.innerHTML = `<h3>Review Wrong Answers (${quizWrong.length})</h3>` +
        quizWrong.map((w) => `
          <div class="qa-card">
            <div class="qa-content">
              <div class="qa-q">${escapeHtml(w.item.q)}</div>
              <div class="qa-a">✓ ${escapeHtml(w.correct)}</div>
            </div>
          </div>`).join("");
    }
  }

  document.getElementById("retryQuizBtn").addEventListener("click", startQuiz);
  document.getElementById("newQuizBtn").addEventListener("click", resetQuizUI);

  // Progress Tab
  function renderProgressTab() {
    if (!ACTIVE_SUBJ) return;
    const ss = getSubjState(ACTIVE_SUBJ.id);
    const msSet = new Set(ss.mastered);
    const bmSet = new Set(ss.bookmarks);

    const progEl = document.getElementById("partProgressList");
    progEl.innerHTML = ACTIVE_SUBJ.parts.map((p) => {
      const done = p.questions.filter((q) => msSet.has(q.id)).length;
      const pct = p.questions.length ? Math.round((done / p.questions.length) * 100) : 0;
      return `
        <div class="part-prog-item">
          <div class="part-prog-label"><span>${escapeHtml(p.title)}</span><span>${done}/${p.questions.length} (${pct}%)</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>`;
    }).join("");

    const bmItems = allQuestions().filter((q) => bmSet.has(q.id));
    document.getElementById("bmCountHeader").textContent = bmItems.length;
    const bmList = document.getElementById("bookmarksList");
    bmList.innerHTML = "";
    if (!bmItems.length) {
      bmList.innerHTML = '<p class="muted">কোনো আইটেম বুকমার্ক করা হয়নি। Study Notes বা Flashcards থেকে 🔖 বাটনে ক্লিক করে সেভ করুন।</p>';
    } else {
      bmItems.forEach((item) => bmList.appendChild(createQACard(item, true, msSet.has(item.id))));
    }
  }

  document.getElementById("resetProgressBtn").addEventListener("click", () => {
    if (!ACTIVE_SUBJ) return;
    if (confirm(`${ACTIVE_SUBJ.name} বিষয়ের সব Bookmarks ও Mastered progress রিসেট করতে চান?`)) {
      state.subjects[ACTIVE_SUBJ.id] = { bookmarks: [], mastered: [], lastQuiz: null };
      saveState();
      updateSubjectStats();
      renderProgressTab();
      renderNotes();
    }
  });

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  async function init() {
    applyTheme(state.theme || "light");
    try {
      const res = await fetch("data/subjects_index.json");
      INDEX = await res.json();
      renderDashboard();
    } catch (e) {
      document.getElementById("subjectsGrid").innerHTML = '<div class="controls-card">Failed to load subjects_index.json. Please run via local server or GitHub Pages.</div>';
    }
  }

  init();
})();
