(() => {
  const STORAGE_KEY = "tet2_history_state_v1";
  let DATA = window.HISTORY_DATA || null;

  const state = loadState();
  let hideAnswers = false;
  let notesFilter = "all";
  let fcDeck = [];
  let fcIndex = 0;
  let quizQuestions = [];
  let quizIndex = 0;
  let quizScore = 0;
  let quizWrong = [];
  let deferredPrompt = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { bookmarks: [], mastered: [], lastQuiz: null, theme: "light" };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
    updateStatsStrip();
  }

  function allQuestions() {
    if (!DATA) return [];
    const list = [];
    for (const p of DATA.parts) {
      for (const q of p.questions) {
        list.push({ ...q, partId: p.id, partTitle: p.title });
      }
    }
    return list;
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const btn = document.getElementById("themeToggle");
    if (btn) btn.textContent = theme === "dark" ? "☀️" : "🌙";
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

  // Tabs
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.tab;
      document.getElementById(`tab-${target}`).classList.add("active");
      if (target === "progress") renderProgressTab();
    });
  });

  function updateStatsStrip() {
    const total = DATA ? DATA.totalQuestions : 0;
    document.getElementById("statTotal").textContent = total;
    document.getElementById("statMastered").textContent = state.mastered.length;
    document.getElementById("statBookmarks").textContent = state.bookmarks.length;
    document.getElementById("statQuizBest").textContent = state.lastQuiz || "—";
  }

  function populateSelects() {
    const partSelect = document.getElementById("partSelect");
    const fcPartSelect = document.getElementById("fcPartSelect");
    const quizPartSelect = document.getElementById("quizPartSelect");

    DATA.parts.forEach((p) => {
      const label = `${p.id}: ${p.title} (${p.questions.length})`;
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
    DATA.parts.forEach((p) => {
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

  // Notes Rendering
  function renderNotes() {
    const query = document.getElementById("searchInput").value.trim().toLowerCase();
    const partId = document.getElementById("partSelect").value;
    const secVal = document.getElementById("sectionSelect").value;
    const bmSet = new Set(state.bookmarks);
    const msSet = new Set(state.mastered);

    const listEl = document.getElementById("notesList");
    const tablesEl = document.getElementById("tablesContainer");
    const metaEl = document.getElementById("notesMeta");

    tablesEl.innerHTML = "";
    listEl.innerHTML = "";

    // Render tables when applicable
    if (!query && notesFilter === "all") {
      DATA.parts.forEach((p) => {
        if ((partId === "ALL" || p.id === partId) && p.tables && p.tables.length) {
          p.tables.forEach((t) => {
            if (secVal !== "ALL" && t.section !== secVal) return;
            const wrap = document.createElement("div");
            wrap.className = "table-wrap";
            let html = `<h3 style="margin:0 0 8px">${escapeHtml(t.section)}</h3><table><thead><tr>`;
            t.headers.forEach((h) => (html += `<th>${escapeHtml(h)}</th>`));
            html += "</tr></thead><tbody>";
            t.rows.forEach((r) => {
              html += "<tr>" + r.map((c) => `<td>${escapeHtml(c)}</td>`).join("") + "</tr>";
            });
            html += "</tbody></table>";
            wrap.innerHTML = html;
            tablesEl.appendChild(wrap);
          });
        }
      });
    }

    const filtered = allQuestions().filter((item) => {
      if (partId !== "ALL" && item.partId !== partId) return false;
      if (secVal !== "ALL" && item.section !== secVal) return false;
      if (notesFilter === "starred" && !item.starred) return false;
      if (notesFilter === "bookmarked" && !bmSet.has(item.id)) return false;
      if (query) {
        const hay = `${item.q} ${item.a} ${item.section} ${item.partTitle}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    metaEl.textContent = `Showing ${filtered.length} question${filtered.length === 1 ? "" : "s"}`;

    if (!filtered.length) {
      listEl.innerHTML = '<div class="controls-card muted">কোনো প্রশ্ন পাওয়া যায়নি। অন্য ফিল্টার বা সার্চ চেষ্টা করুন।</div>';
      return;
    }

    const frag = document.createDocumentFragment();
    let lastSecKey = "";
    const limit = Math.min(filtered.length, 250);

    for (let i = 0; i < limit; i++) {
      const item = filtered[i];
      const secKey = `${item.partId} — ${item.section}`;
      if (secKey !== lastSecKey) {
        const hdr = document.createElement("div");
        hdr.className = "section-header";
        hdr.textContent = `${item.partId}: ${item.section}`;
        frag.appendChild(hdr);
        lastSecKey = secKey;
      }
      frag.appendChild(createQACard(item, bmSet.has(item.id), msSet.has(item.id)));
    }

    listEl.appendChild(frag);

    if (filtered.length > limit) {
      const moreBtn = document.createElement("button");
      moreBtn.className = "btn btn-secondary btn-lg";
      moreBtn.textContent = `Load remaining ${filtered.length - limit} questions...`;
      moreBtn.addEventListener("click", () => {
        moreBtn.remove();
        const f2 = document.createDocumentFragment();
        for (let i = limit; i < filtered.length; i++) {
          const item = filtered[i];
          const secKey = `${item.partId} — ${item.section}`;
          if (secKey !== lastSecKey) {
            const hdr = document.createElement("div");
            hdr.className = "section-header";
            hdr.textContent = `${item.partId}: ${item.section}`;
            f2.appendChild(hdr);
            lastSecKey = secKey;
          }
          f2.appendChild(createQACard(item, bmSet.has(item.id), msSet.has(item.id)));
        }
        listEl.appendChild(f2);
      });
      listEl.appendChild(moreBtn);
    }
  }

  function createQACard(item, isBm, isMs) {
    const card = document.createElement("div");
    card.className = "qa-card" + (isMs ? " is-mastered" : "");

    const content = document.createElement("div");
    content.className = "qa-content";
    content.innerHTML = `
      <div class="qa-q"><span class="qa-num">${escapeHtml(item.num)}.</span> ${escapeHtml(item.q)} ${item.starred ? '<span title="Sir Highlighted">★</span>' : ""}</div>
      <div class="qa-a ${hideAnswers ? "blurred" : ""}" title="${hideAnswers ? "Click to reveal" : ""}">— ${escapeHtml(item.a)}</div>
      ${item.note ? `<div class="qa-note">📝 Board note: ${escapeHtml(item.note)}</div>` : ""}
    `;
    const ansEl = content.querySelector(".qa-a");
    ansEl.addEventListener("click", () => ansEl.classList.remove("blurred"));

    const actions = document.createElement("div");
    actions.className = "qa-actions";

    const bmBtn = document.createElement("button");
    bmBtn.className = "icon-btn" + (isBm ? " active-bm" : "");
    bmBtn.textContent = "🔖";
    bmBtn.title = "Bookmark";
    bmBtn.addEventListener("click", () => {
      toggleId(state.bookmarks, item.id);
      bmBtn.classList.toggle("active-bm");
      saveState();
    });

    const msBtn = document.createElement("button");
    msBtn.className = "icon-btn" + (isMs ? " active-ms" : "");
    msBtn.textContent = "✓";
    msBtn.title = "Mark Mastered";
    msBtn.addEventListener("click", () => {
      toggleId(state.mastered, item.id);
      msBtn.classList.toggle("active-ms");
      card.classList.toggle("is-mastered");
      saveState();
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
    const sel = document.getElementById("fcPartSelect").value;
    const bmSet = new Set(state.bookmarks);
    fcDeck = allQuestions().filter((q) => {
      if (sel === "ALL") return true;
      if (sel === "BOOKMARKS") return bmSet.has(q.id);
      if (sel === "STARRED") return q.starred;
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
      document.getElementById("fcNote").classList.add("hidden");
      return;
    }
    const item = fcDeck[fcIndex];
    document.getElementById("fcCounter").textContent = `${fcIndex + 1} / ${fcDeck.length}`;
    document.getElementById("fcSection").textContent = `${item.partId} • ${item.section}`;
    document.getElementById("fcQuestion").textContent = `${item.num}. ${item.q}`;
    document.getElementById("fcAnswer").textContent = item.a;
    const noteEl = document.getElementById("fcNote");
    if (item.note) {
      noteEl.textContent = `📝 ${item.note}`;
      noteEl.classList.remove("hidden");
    } else {
      noteEl.classList.add("hidden");
    }
    document.getElementById("fcBookmarkBtn").textContent = state.bookmarks.includes(item.id) ? "🔖 Saved" : "🔖 Save";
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
    toggleId(state.bookmarks, fcDeck[fcIndex].id);
    saveState();
    renderFlashcard();
  });
  document.getElementById("fcMasterBtn").addEventListener("click", () => {
    if (!fcDeck.length) return;
    const id = fcDeck[fcIndex].id;
    if (!state.mastered.includes(id)) state.mastered.push(id);
    saveState();
    fcIndex = (fcIndex + 1) % fcDeck.length;
    renderFlashcard();
  });

  // Quiz
  function startQuiz() {
    const partId = document.getElementById("quizPartSelect").value;
    const count = parseInt(document.getElementById("quizCountSelect").value, 10);
    const pool = allQuestions().filter((q) => {
      if (partId !== "ALL" && q.partId !== partId) return false;
      return q.a && q.a.length > 1 && q.a.length < 140 && !q.a.includes("[...]");
    });
    if (pool.length < 4) return alert("এই অধ্যায়ে কুইজের জন্য পর্যাপ্ত প্রশ্ন নেই।");

    shuffle(pool);
    const selected = pool.slice(0, Math.min(count, pool.length));
    const allPool = allQuestions().filter((q) => q.a && q.a.length > 1 && q.a.length < 140);

    quizQuestions = selected.map((item) => {
      const samePart = pool.filter((x) => x.a !== item.a);
      const distSource = samePart.length >= 3 ? samePart : allPool.filter((x) => x.a !== item.a);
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
    renderQuizQuestion();
  }

  function renderQuizQuestion() {
    const qObj = quizQuestions[quizIndex];
    const total = quizQuestions.length;
    document.getElementById("quizProgress").textContent = `Question ${quizIndex + 1} / ${total}`;
    document.getElementById("quizScoreLive").textContent = `Score: ${quizScore}`;
    document.getElementById("quizProgressBar").style.width = `${((quizIndex + 1) / total) * 100}%`;
    document.getElementById("quizMeta").textContent = `${qObj.item.partId} • ${qObj.item.section}`;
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
    if (quizIndex < quizQuestions.length) {
      renderQuizQuestion();
    } else {
      showQuizResult();
    }
  });

  function showQuizResult() {
    document.getElementById("quizActive").classList.add("hidden");
    document.getElementById("quizResult").classList.remove("hidden");
    const total = quizQuestions.length;
    const pct = Math.round((quizScore / total) * 100);
    document.getElementById("resultScore").textContent = `${quizScore} / ${total} (${pct}%)`;
    document.getElementById("resultMsg").textContent =
      pct >= 80 ? "অসাধারণ প্রস্তুতি! 🔥" : pct >= 50 ? "ভালো হয়েছে, আরও রিভিশন করুন! 👍" : "চিন্তা নেই, Notes ও Flashcards থেকে আবার পড়ুন! 📚";

    state.lastQuiz = `${quizScore}/${total}`;
    saveState();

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
  document.getElementById("newQuizBtn").addEventListener("click", () => {
    document.getElementById("quizResult").classList.add("hidden");
    document.getElementById("quizSetup").classList.remove("hidden");
  });

  // Progress Tab
  function renderProgressTab() {
    const msSet = new Set(state.mastered);
    const bmSet = new Set(state.bookmarks);
    const progEl = document.getElementById("partProgressList");
    progEl.innerHTML = DATA.parts.map((p) => {
      const done = p.questions.filter((q) => msSet.has(q.id)).length;
      const pct = p.questions.length ? Math.round((done / p.questions.length) * 100) : 0;
      return `
        <div class="part-prog-item">
          <div class="part-prog-label"><span>${escapeHtml(p.id)}: ${escapeHtml(p.title)}</span><span>${done}/${p.questions.length} (${pct}%)</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>`;
    }).join("");

    const bmItems = allQuestions().filter((q) => bmSet.has(q.id));
    document.getElementById("bmCountHeader").textContent = bmItems.length;
    const bmList = document.getElementById("bookmarksList");
    bmList.innerHTML = "";
    if (!bmItems.length) {
      bmList.innerHTML = '<p class="muted">কোনো প্রশ্ন বুকমার্ক করা হয়নি। Notes বা Flashcards থেকে 🔖 বাটনে ক্লিক করে সেভ করুন।</p>';
    } else {
      bmItems.forEach((item) => bmList.appendChild(createQACard(item, true, msSet.has(item.id))));
    }
  }

  document.getElementById("resetProgressBtn").addEventListener("click", () => {
    if (confirm("সব Bookmarks ও Mastered progress রিসেট করতে চান?")) {
      state.bookmarks = [];
      state.mastered = [];
      state.lastQuiz = null;
      saveState();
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

  // Init
  async function init() {
    applyTheme(state.theme || "light");
    if (!DATA) {
      try {
        const res = await fetch("data/history_data.json");
        DATA = await res.json();
      } catch (e) {
        document.getElementById("notesList").innerHTML = '<div class="controls-card">Failed to load history_data.json</div>';
        return;
      }
    }
    populateSelects();
    updateStatsStrip();
    renderNotes();
    buildFlashcardDeck();
  }

  init();
})();
