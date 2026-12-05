(() => {
  "use strict";

  const STORAGE_KEY = window._foodlogStorageKey || "foodlog_xyz_v2";
  const LEGACY_KEY = "foodlog_xyz_v1";
  const MEALS = ["Breakfast", "Lunch", "Dinner", "Snacks"];
  const MEAL_ICONS = {
    Breakfast: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 18a7 7 0 0 1 14 0M12 4v3M4.6 8.6l1.4 1.4M19.4 8.6 18 10M2 18h2M20 18h2"/></svg>`,
    Lunch: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"/></svg>`,
    Dinner: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/><path d="M16.5 4.5l.4 1.2 1.2.4-1.2.4-.4 1.2-.4-1.2-1.2-.4 1.2-.4Z"/></svg>`,
    Snacks: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9 3 3 0 0 1-3-3 3 3 0 0 1-3-3 3 3 0 0 1-3-3Z"/><circle cx="9.5" cy="12" r="1"/><circle cx="13.5" cy="15" r="1"/><circle cx="14.5" cy="9.5" r="1"/></svg>`
  };
  const MEAL_META = {
    Breakfast: { glyph: "AM", time: "Morning meal", icon: MEAL_ICONS.Breakfast },
    Lunch: { glyph: "12", time: "Midday meal", icon: MEAL_ICONS.Lunch },
    Dinner: { glyph: "PM", time: "Evening meal", icon: MEAL_ICONS.Dinner },
    Snacks: { glyph: "+", time: "Anytime", icon: MEAL_ICONS.Snacks }
  };
  const NUTRIENTS = ["calories", "protein", "carbs", "fat", "fiber", "saturatedFat", "transFat", "cholesterol", "sodium", "sugars", "addedSugars", "vitaminD", "calcium", "iron", "potassium", "vitaminA", "vitaminC"];
  const DAILY_VALUES = { fat: 78, saturatedFat: 20, cholesterol: 300, sodium: 2300, carbs: 275, fiber: 28, addedSugars: 50, vitaminD: 20, calcium: 1300, iron: 18, potassium: 4700, vitaminA: 900, vitaminC: 90 };

  const FOOD_ROWS = (window.FOODLOG_DATA && window.FOODLOG_DATA.FOOD_ROWS) || [];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const round = (value, digits = 0) => Number(Number(value || 0).toFixed(digits));
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const formatNumber = value => Math.round(value || 0).toLocaleString();
  const escapeHtml = value => { const node = document.createElement("div"); node.textContent = String(value ?? ""); return node.innerHTML; };
  const iso = date => { const d = new Date(date); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const todayIso = () => iso(new Date());
  const addDays = (date, amount) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + amount); return iso(d); };

  const {estimatedMicros,labelValues} = window.FoodLogNutrients;

  const BUILTIN_FOODS = FOOD_ROWS.map((row, index) => {
    const [name, serving, category, calories, protein, carbs, fat, fiber] = row;
    return { id: `f${String(index + 1).padStart(3, "0")}`, name, serving, category, calories, protein, carbs, fat, fiber, ...estimatedMicros(category, calories, fat, carbs, fiber), source: "Foodlog built-in", estimated: true };
  });

  function emptyTotals() { return Object.fromEntries(NUTRIENTS.map(key => [key, 0])); }
  function normalizeFood(food) {
    const normalized = labelValues(food);
    NUTRIENTS.forEach(key => normalized[key] = Number(normalized[key] || 0));
    return normalized;
  }
  function nutritionOf(items) {
    return items.reduce((sum, raw) => {
      const item = normalizeFood(raw);
      NUTRIENTS.forEach(key => sum[key] += item[key] * Number(item.servings || 1));
      return sum;
    }, emptyTotals());
  }

  // Shared FDA Nutrition Facts label (single source of truth in foods-data.js).
  const FDA = (data, opts) => (window.FOODLOG_DATA && window.FOODLOG_DATA.fdaLabel) ? window.FOODLOG_DATA.fdaLabel(data, opts) : "";
  function scaledNutrients(food, servings) {
    const n = normalizeFood(food); const s = Number(servings || 1); const out = {};
    NUTRIENTS.forEach(key => out[key] = n[key] * s);
    out.serving = food.serving; out.category = food.category;
    return out;
  }

  function seedData() {
    const accountDiary = !!getSession()?.user?.id;
    const entries = {};
    const rotations = [
      ["f004","Breakfast",1],["f003","Breakfast",.75],["f006","Breakfast",1],["f007","Lunch",1],["f008","Lunch",.8],["f009","Lunch",1],["f014","Snacks",1],["f013","Snacks",1],["f010","Dinner",1],["f011","Dinner",1],["f012","Dinner",1]
    ];
    for (let offset = 0; offset < (accountDiary ? 0 : 180); offset++) {
      const date = addDays(todayIso(), -offset);
      const isRestDay = offset === 14 || (offset > 14 && offset % 7 === 0);
      const count = offset === 0 ? rotations.length : 5 + (offset % 3);
      const shifted = rotations.slice(offset % 4).concat(rotations).slice(0, count);
      entries[date] = {
        water: isRestDay ? 0 : clamp(8 - (offset % 4), 4, 8),
        items: isRestDay ? [] : shifted.map(([foodId, meal, servings], index) => {
          const food = BUILTIN_FOODS.find(item => item.id === foodId);
          return { ...food, entryId: `demo-${offset}-${index}`, meal, servings: round(servings * (1 + (((offset + index) % 3) - 1) * .08), 1) };
        })
      };
    }
    const exercises = [
      { id: "ex-1", date: addDays(todayIso(), -1), type: "Walking", minutes: 42, calories: 210, notes: "Evening walk" },
      { id: "ex-2", date: addDays(todayIso(), -3), type: "Strength training", minutes: 55, calories: 330, notes: "Upper body" },
      { id: "ex-3", date: addDays(todayIso(), -5), type: "Cycling", minutes: 36, calories: 285, notes: "Steady ride" }
    ];
    const weights = Array.from({ length: 12 }, (_, index) => ({
      id: `weight-${index}`,
      date: addDays(todayIso(), -(11 - index) * 7),
      weight: round(184.6 - index * .42 + (index % 3) * .12, 1),
      notes: ""
    }));
    return {
      version: 3,
      goals: { calories: 2200, protein: 150, carbs: 240, fat: 70, fiber: 30, water: 8 },
      profile: {
        displayName: "My foodlog", email: "", birthday: "", favoriteFood: "Salmon bowl", location: "",
        foodPhilosophy: "Balanced", bio: "Building better habits one useful log at a time.", photo: "",
        currentWeight: 180, goalWeight: 170, height: 70, activityLevel: "Moderately active",
        primaryGoal: "Improve nutrition", exerciseGoal: 150, sidebarMetric: "calories",
        weightUnit: "lb", weekStart: "monday", calendarDefault: "month"
      },
      exercises:accountDiary?[]:exercises, weights:accountDiary?[]:weights, entries, customFoods: [], importedFoods: [], foodOverrides: {}
    };
  }

  function migrateState(saved) {
    const seeded = seedData();
    const result = {
      version: 3,
      goals: saved?.goals || seeded.goals,
      profile: { ...seeded.profile, ...(saved?.profile || {}) },
      exercises: saved?.exercises || seeded.exercises,
      weights: saved?.weights || seeded.weights,
      entries: saved?.entries || seeded.entries,
      customFoods: saved?.customFoods || [],
      importedFoods: saved?.importedFoods || [],
      foodOverrides: saved?.foodOverrides || {}
    };
    const looksDemo = Object.values(result.entries).flatMap(day => day.items || []).some(item => String(item.entryId).startsWith("demo-") || String(item.entryId).startsWith("history-"));
    if (looksDemo && Object.keys(result.entries).length < 30) result.entries = { ...seeded.entries, ...result.entries };
    return result;
  }

  function loadState() {
    try {
      const current = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (current) return migrateState(current);
      if (window._foodlogStorageKey) return seedData();
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY));
      if (legacy) return migrateState(legacy);
    } catch (error) { console.warn("Could not read saved foodlog data", error); }
    return seedData();
  }

  let state = loadState();
  let selectedDate = todayIso();
  function mealForCurrentTime(){const h=new Date().getHours();return h<11?"Breakfast":h<15?"Lunch":h<20?"Dinner":"Snacks";}
  let selectedMeal = mealForCurrentTime();
  let selectedFood = null;
  let pendingPhoto = "";
  let editingEntryPhoto = "";
  let editingEntryItem = null;
  const openMealLabels = new Set();
  let reportPeriod = "week";
  let reportAnchor = todayIso();
  let calendarMode = state.profile.calendarDefault || "month";
  let calendarAnchor = todayIso();
  let weekAnchor = todayIso();
  let monthAnchor = todayIso();
  let scanStream = null;
  let scanCapturedAt = null;
  let scanImage = "";
  let scanItems = [];
  let scanSummary = "";

  let editRevision = 0;
  function saveState() {
    editRevision++;
    if(getSession()?.user?.id) window.FoodLogSync.queue(state);
    else {
      try { localStorage.setItem(STORAGE_KEY,JSON.stringify(state)); }
      catch { toast("Storage is full","This device could not save the diary."); }
    }
  }
  function getDay(date = selectedDate) {
    if (!state.entries[date]) state.entries[date] = { water: 0, items: [] };
    return state.entries[date];
  }
  function allFoods() {
    return [...BUILTIN_FOODS, ...state.customFoods, ...state.importedFoods].map(food => normalizeFood({ ...food, ...(state.foodOverrides[food.id] || {}), id: food.id }));
  }
  function findFood(id) { return allFoods().find(food => food.id === id); }
  function currentItems() { return getDay().items || []; }

  function showApp(pushUrl = true) {
    $("#landing").style.display = "none";
    $("#appShell").classList.remove("app-hidden");
    if (pushUrl && location.pathname !== "/app") history.pushState({ app: true }, "", "/app");
    window.scrollTo(0, 0);
    if (restored) greetFoody();
  }
  function showLanding(event, pushUrl = true) {
    event?.preventDefault?.();
    $("#appShell").classList.add("app-hidden");
    $("#landing").style.display = "block";
    if (pushUrl && location.pathname !== "/") history.pushState({ app: false }, "", "/");
    window.scrollTo(0, 0);
  }

  function renderDate() {
    const date = new Date(`${selectedDate}T12:00:00`);
    const isToday = selectedDate === todayIso();
    const isYesterday = selectedDate === addDays(todayIso(), -1);
    const isFuture = selectedDate > todayIso();
    $("#dateLabel").textContent = isToday ? "Today" : isYesterday ? "Yesterday" : isFuture ? "Planned day" : date.toLocaleDateString("en-US", { weekday: "long" });
    $("#fullDateLabel").textContent = date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    $("#datePicker").value = selectedDate;
    $("#nextDay").disabled = false;
    $("#nextDay").style.opacity = "1";
    $("#plannedBanner").hidden = !isFuture;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening.";
    $("#greeting").textContent = isToday ? greeting : isFuture ? `Plan ${date.toLocaleDateString("en-US", { weekday: "long" })}.` : `${date.toLocaleDateString("en-US", { weekday: "long" })}'s log.`;
  }

  function qualityScore(totals, items = currentItems()) {
    if (!totals.calories) return 0;
    const ratios = ["calories", "protein", "carbs", "fat", "fiber"].map(key => clamp(1 - Math.abs(1 - totals[key] / state.goals[key]), 0, 1));
    const variety = clamp(new Set(items.map(item => item.category)).size / 5, 0, 1);
    return Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length * .85 + variety * .15) * 100);
  }

  function renderDashboard() {
    const items = currentItems();
    const totals = nutritionOf(items);
    const goals = state.goals;
    const progress = clamp(totals.calories / goals.calories, 0, 1.15);
    const score = qualityScore(totals);
    $("#caloriesConsumed").textContent = formatNumber(totals.calories);
    $("#calorieGoal").textContent = formatNumber(goals.calories);
    $("#caloriesRemaining").textContent = formatNumber(Math.max(0, goals.calories - totals.calories));
    $("#caloriePercent").textContent = `${Math.round(goals.calories > 0 ? totals.calories / goals.calories * 100 : 0)}%`;
    $("#calorieRing").style.setProperty("--progress", `${Math.min(progress, 1) * 360}deg`);
    ["protein", "carbs", "fat", "fiber"].forEach(key => {
      $(`#${key}Value`).textContent = formatNumber(totals[key]);
      $(`#${key}Goal`).textContent = formatNumber(goals[key]);
      $(`#${key}Bar`).style.width = `${clamp(totals[key] / goals[key] * 100, 0, 100)}%`;
      $(`[data-macro="${key}"]`).classList.add("hover-info");
      $(`[data-macro="${key}"]`).dataset.tip = macroTip(key, totals[key], goals[key]);
    });
    $("#qualityScore").textContent = score;
    $("#scoreBar").style.width = `${score}%`;
    $("#scoreMessage").textContent = score >= 90 ? "Excellent balance. You are close to every major target." : score >= 75 ? "Strong day. Your meals are varied and tracking well." : score >= 50 ? "A solid start. A balanced next meal will close the gaps." : totals.calories ? "Keep logging. Your daily picture is still taking shape." : "Log your first meal to calculate a daily score.";
    $("#completionBadge").textContent = totals.calories > goals.calories * 1.1 ? "Over target" : progress >= .75 ? "On track" : "In progress";
    $("#energyByMeal").innerHTML = MEALS.map(meal => {
      const mealItems = items.filter(it=>it.meal===meal);
      const kcal = nutritionOf(mealItems).calories;
      const filled = selectedDate <= todayIso() && mealItems.some(item => !item.planned);
      return `<button type="button" data-diary-detail="${meal}" data-meal-color="${meal}" data-filled="${filled}"><span>${meal}</span><strong>${formatNumber(kcal)} kcal</strong></button>`;
    }).join("");
    $("#mealCount").textContent = items.length;
    $("#mealCalories").textContent = formatNumber(totals.calories);
    renderMeals();
    renderDayLabel(items, totals, score);
    renderWater();
    renderWeekDots();
    renderProfileSummary();
    renderHeaderUser();
    renderSidebarMeals();
  }

  function showDiaryDetail(key) {
    const items=currentItems(), totals=nutritionOf(items);
    const names={facts:"Nutrition Facts",calories:"Daily energy",score:"Nutrition quality",protein:"Protein",carbs:"Carbohydrates",fat:"Fat",fiber:"Fiber"};
    $("#diaryDetailTitle").textContent=names[key]||key;
    $("#detailDate").textContent=new Date(selectedDate+"T12:00:00").toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",year:"numeric"});
    const body=$("#detailBody");
    const row=(label,value)=>`<div class="detail-line"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`;
    if(key==="facts") body.innerHTML=FDA(totals,{title:"Nutrition Facts",sizeLabel:"Diary total",servingSize:items.length+" logged entries",estimated:true});
    else if(key==="calories") body.innerHTML=row("Eaten",formatNumber(totals.calories)+" kcal")+row("Daily goal",formatNumber(state.goals.calories)+" kcal")+MEALS.map(m=>row(m,formatNumber(nutritionOf(items.filter(it=>it.meal===m)).calories)+" kcal")).join("");
    else if(key==="score") body.innerHTML=row("Daily score",qualityScore(totals)+" / 100")+row("Protein",formatNumber(totals.protein)+" g")+row("Fiber",formatNumber(totals.fiber)+" g")+row("Logged entries",items.length);
    else {
      const isMeal=MEALS.includes(key), nutrient=isMeal?"calories":key, unit=isMeal?" kcal":" g";
      const entries=isMeal?items.filter(it=>it.meal===key):items;
      body.innerHTML=row("Logged total",formatNumber(nutritionOf(entries)[nutrient])+unit)+(isMeal?"":row("Daily goal",formatNumber(state.goals[key])+unit))+
        entries.map(it=>row(it.name,formatNumber(nutritionOf([it])[nutrient])+unit)).join("")+(entries.length?"":"<p>No foods logged yet.</p>");
    }
    $("#diaryDetail").showModal();
  }
  document.addEventListener("click",event=>{
    const target=event.target.closest("[data-diary-detail]");
    if(target)showDiaryDetail(target.dataset.diaryDetail);
  });
  document.addEventListener("keydown",event=>{
    if(event.target.matches('[role="button"][data-diary-detail]') && ["Enter"," "].includes(event.key)){
      event.preventDefault();event.target.click();
    }
  });

  function renderDayLabel(items, totals, score) {
    const el = $("#dayNutritionLabel"); if (!el) return;
    const isToday = selectedDate === todayIso();
    const dateLabel = isToday ? "Today" : new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const mealsWith = new Set(items.map(item => item.meal)).size;
    if (!items.length) {
      el.innerHTML = FDA({}, { title: "Nutrition Facts", sizeLabel: "Day total", servingSize: `${dateLabel} · nothing logged`, estimated: true });
    } else {
      el.innerHTML = FDA(totals, { title: "Nutrition Facts", servings: `${items.length} item${items.length === 1 ? "" : "s"} across ${mealsWith} meal${mealsWith === 1 ? "" : "s"}`, sizeLabel: "Day total", servingSize: dateLabel, estimated: true });
    }
    const mini = $("#dayNutritionMeta");
    if (mini) mini.innerHTML = `<span><strong>${formatNumber(totals.calories)}</strong> kcal</span><span><strong>${score}</strong>/100 score</span><span><strong>${items.length}</strong> items</span>`;
    renderDayBreakdown(items, totals);
    syncDayNotes();
  }

  function renderDayBreakdown(items, dayTotals) {
    const el = $("#dayMealsBreakdown"); if (!el) return;
    const dayCal = (dayTotals || nutritionOf(items)).calories || 0;
    const logged = selectedDate <= todayIso() ? loggedMeals(selectedDate) : new Set();
    const rows = MEALS.map(meal => {
      const mealItems = items.filter(item => item.meal === meal);
      if (!mealItems.length) return "";
      const t = nutritionOf(mealItems);
      const share = dayCal ? Math.round(t.calories / dayCal * 100) : 0;
      return `<li class="hover-info" data-meal-color="${meal}" data-filled="${logged.has(meal)}" data-tip="${meal}: ${formatNumber(t.calories)} kcal · P ${round(t.protein, 1)}g · C ${round(t.carbs, 1)}g · F ${round(t.fat, 1)}g · ${round(t.sodium)}mg sodium · ${round(t.sugars, 1)}g sugars">
        <span class="dmb-ic meal-glyph-${meal.toLowerCase()}">${diaryMealIcon(meal, logged.has(meal))}</span>
        <span class="dmb-copy"><strong>${meal}</strong><span>${mealItems.length} item${mealItems.length === 1 ? "" : "s"} · ${share}% of day's kcal</span></span>
        <span class="dmb-bar" aria-hidden="true"><i style="width:${Math.max(4, share)}%"></i></span>
        <strong class="dmb-kcal">${formatNumber(t.calories)}<em>kcal</em></strong>
      </li>`;
    }).join("");
    el.innerHTML = `<div class="dmb-head"><strong>${logged.size}</strong> of ${MEALS.length} meals logged${logged.size ? "" : " yet"}</div>` +
      (rows ? `<ul>${rows}</ul>` : `<p class="dmb-empty">No meals logged for this day yet. Use <b>Log food</b>, <b>Describe</b>, or <b>Scan food</b> to start.</p>`);
  }

  let notesTimer = null;
  function syncDayNotes() {
    const ta = $("#dayNotes"); if (!ta) return;
    if (document.activeElement !== ta) ta.value = getDay().notes || "";
    const status = $("#dayNotesStatus"); if (status) status.textContent = (getDay().notes || "").trim() ? "Saved" : "";
  }
  function onDayNotesInput() {
    const ta = $("#dayNotes"); if (!ta) return;
    const status = $("#dayNotesStatus"); if (status) status.textContent = "Saving…";
    clearTimeout(notesTimer);
    notesTimer = setTimeout(() => { getDay().notes = ta.value; saveState(); if (status) status.textContent = ta.value.trim() ? "Saved" : ""; }, 450);
  }

  // ---- Header account avatar + rich dropdown ----
  function getSession() { try { return JSON.parse(localStorage.getItem("foodlog_session")) || null; } catch { return null; } }
  function headerInitials(name, email) {
    const base = (name || email || state.profile.displayName || "FL").trim();
    const parts = base.split(/\s+/).slice(0, 2).map(part => part[0]).join("");
    return (parts || base.slice(0, 2)).toUpperCase();
  }
  function renderHeaderUser() {
    const btn = $("#topUserBtn"); if (!btn) return;
    const session = getSession(); const u = (session && session.user) || {};
    const name = u.name || state.profile.displayName || "My foodlog";
    const email = u.email || state.profile.email || "Private account";
    const avatar = u.avatar || state.profile.photo || "";
    const avHtml = avatar ? `<img src="${avatar}" alt="" referrerpolicy="no-referrer">` : headerInitials(name, email);
    btn.innerHTML = avHtml; btn.classList.toggle("has-img", !!avatar);
    const tumAv = $("#tumAvatar"); if (tumAv) { tumAv.innerHTML = avHtml; tumAv.classList.toggle("has-img", !!avatar); }
    $("#tumName").textContent = name;
    $("#tumEmail").textContent = email;
    const totals = nutritionOf(state.entries[todayIso()]?.items || []);
    const exerciseMinutes = weekExercise().reduce((sum, item) => sum + Number(item.minutes || 0), 0);
    const stats = [
      ["Today", `${formatNumber(totals.calories)} kcal`],
      ["Left", `${formatNumber(Math.max(0, state.goals.calories - totals.calories))} kcal`],
      ["Streak", `${calculateStreak()} days`],
      ["Weight", `${round(latestWeight(), 1)} ${state.profile.weightUnit}`],
      ["Goal", `${round(state.profile.goalWeight, 1)} ${state.profile.weightUnit}`],
      ["Exercise", `${exerciseMinutes} min/wk`]
    ];
    $("#tumStats").innerHTML = stats.map(([label, value]) => `<div class="tum-stat"><span>${label}</span><strong>${value}</strong></div>`).join("");
  }
  function toggleHeaderMenu(force) {
    const menu = $("#topUserMenu"), btn = $("#topUserBtn"); if (!menu) return;
    const open = force == null ? menu.hidden : force;
    menu.hidden = !open; if (btn) btn.setAttribute("aria-expanded", String(open));
  }
  function signOutApp() {
    const session = getSession();
    if (session && session.token) fetch("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${session.token}` } }).catch(() => {});
    localStorage.removeItem("foodlog_session");
    window.location.href = "/";
  }

  // ---- Today view drag-and-drop layout ----
  function defaultTodayOrder() { return ["summary", "daynutrition", "log", "water"]; }
  function applyTodayOrder() {
    const view = $("#todayView"); if (!view) return;
    const saved = state.profile.todayOrder;
    const order = (Array.isArray(saved) && saved.length) ? saved : defaultTodayOrder();
    order.forEach(id => { const el = view.querySelector(`[data-block="${id}"]`); if (el) view.appendChild(el); });
  }
  function saveTodayOrder() {
    const view = $("#todayView"); if (!view) return;
    state.profile.todayOrder = $$("[data-block]", view).map(el => el.dataset.block);
    saveState();
  }
  let draggingBlock = null;
  function getDragAfterBlock(view, y) {
    const blocks = $$("[data-block]:not(.dragging)", view);
    let closest = { offset: -Infinity, el: null };
    blocks.forEach(block => { const box = block.getBoundingClientRect(); const offset = y - box.top - box.height / 2; if (offset < 0 && offset > closest.offset) closest = { offset, el: block }; });
    return closest.el;
  }
  function initTodaySort() {
    const view = $("#todayView"); if (!view) return;
    applyTodayOrder();
    $$("[data-block]", view).forEach(block => {
      const handle = block.querySelector(".block-drag"); if (!handle) return;
      handle.setAttribute("draggable", "true");
      handle.addEventListener("dragstart", event => {
        draggingBlock = block; block.classList.add("dragging");
        event.dataTransfer.effectAllowed = "move";
        try { event.dataTransfer.setData("text/plain", block.dataset.block); } catch (e) {}
        try { event.dataTransfer.setDragImage(block, 24, 24); } catch (e) {}
      });
      handle.addEventListener("dragend", () => {
        if (draggingBlock) draggingBlock.classList.remove("dragging");
        draggingBlock = null;
        $$("[data-block]", view).forEach(b => b.classList.remove("drag-over"));
        saveTodayOrder();
      });
    });
    view.addEventListener("dragover", event => {
      if (!draggingBlock) return;
      event.preventDefault();
      const after = getDragAfterBlock(view, event.clientY);
      $$("[data-block]", view).forEach(b => b.classList.remove("drag-over"));
      if (after == null) view.appendChild(draggingBlock);
      else { view.insertBefore(draggingBlock, after); after.classList.add("drag-over"); }
    });
    view.addEventListener("drop", event => { if (draggingBlock) event.preventDefault(); });
  }

  function renderSidebarMeals() {
    const container = $("#sidebarMeals");
    if (!container) return;
    const items = currentItems();
    const isToday = selectedDate === todayIso();
    const dayLabel = isToday ? "Today" : new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    $("#sidebarMealsLabel") && ($("#sidebarMealsLabel").textContent = `${dayLabel}'s meals`);
    container.innerHTML = MEALS.map(meal => {
      const mealItems = items.filter(item => item.meal === meal);
      const kcal = Math.round(nutritionOf(mealItems).calories);
      const count = mealItems.length;
      const filled = selectedDate <= todayIso() && mealItems.some(item => !item.planned);
      return `<button class="sidebar-meal ${count ? "" : "is-empty"}" data-jump-meal="${meal}" data-filled="${filled}" type="button">
        <span class="sidebar-meal-ic meal-glyph-${meal.toLowerCase()}">${diaryMealIcon(meal, filled)}</span>
        <span class="sidebar-meal-copy"><strong>${meal}</strong><span>${count ? `${count} item${count === 1 ? "" : "s"} · ${formatNumber(kcal)} kcal` : "Nothing yet"}</span></span>
        <span class="sidebar-meal-add" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>
      </button>`;
    }).join("");
    $$("[data-jump-meal]", container).forEach(button => button.addEventListener("click", () => {
      const meal = button.dataset.jumpMeal;
      if (!$("#todayView").classList.contains("active")) switchView("today");
      const target = $(`[data-meal-group="${meal}"]`);
      if (target) {
        setTimeout(() => {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          target.classList.add("meal-flash");
          setTimeout(() => target.classList.remove("meal-flash"), 1200);
        }, 60);
      } else {
        openFoodModal(meal);
      }
    }));
  }

  function macroTip(key, value, goal) {
    const labels = { protein: "Protein supports muscle repair and satiety.", carbs: "Carbohydrates are your body's primary energy source.", fat: "Dietary fat supports hormones and vitamin absorption.", fiber: "Fiber supports digestion and steadier blood sugar." };
    return `${labels[key]} You are at ${Math.round(value / goal * 100)}% of today's target.`;
  }

  const diaryMealArt = {
    Breakfast: '<path d="M4 17h16M7 17a5 5 0 0 1 10 0M12 3v2M4 8l2 2m14-2-2 2M3 21h18"/>',
    Lunch: '<path d="M5 11.5h14a1 1 0 0 1 1 1 8 8 0 0 1-16 0 1 1 0 0 1 1-1ZM9 21h6M8 8q-2-2 0-4m4 4q-2-2 0-5m4 5q-2-2 0-4"/>',
    Dinner: '<path d="M6 18a7.5 7.5 0 1 0 9.6-10A6 6 0 0 1 6 18Zm3-13v4m-2-2h4m7-4v4m-2-2h4"/>',
    Snacks: '<path d="M12 8c-4-4-10-.4-8 6 1.4 4.5 4 7.5 8 5.5 4 2 6.6-1 8-5.5 2-6.4-4-10-8-6Zm0 0q0-5 5-5"/>'
  };
  function diaryMealIcon(meal, filled) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" class="diary-meal-icon">${filled ? '<circle class="diary-icon-ink" cx="12" cy="12" r="10"/>' : ''}${diaryMealArt[meal]}</svg>`;
  }

  function renderMeals() {
    $("#mealGroups").innerHTML = MEALS.map(meal => {
      const mealItems = currentItems().filter(item => item.meal === meal);
      const filled = selectedDate <= todayIso() && mealItems.some(item => !item.planned);
      const totals = nutritionOf(mealItems);
      const rows = mealItems.length ? mealItems.map(item => {
        const normalized = normalizeFood(item);
        const isPlanned = item.planned || selectedDate > todayIso();
        return `<div class="food-row ${isPlanned ? "planned" : ""}" data-edit-entry="${item.entryId}">
          <div class="food-primary">
            <span class="food-thumb">${(item.photo || mediaImg(item.name)) ? `<img src="${item.photo || mediaImg(item.name)}" alt="">` : `<span class="food-thumb-emoji">${escapeHtml(item.emoji || mediaEmoji(item.name, item.category))}</span>`}</span>
            <span class="food-primary-copy"><strong>${escapeHtml(item.name)}${isPlanned ? `<small class="planned-pill">Planned</small>` : ""}</strong><span>${round(item.servings, 1)} × ${escapeHtml(item.serving)}</span></span>
          </div>
          <div class="food-nutrient hover-info" data-tip="Calories (kcal) = food energy. This portion: ${formatNumber(normalized.calories * item.servings)} kcal · ${round(normalized.sodium * item.servings)}mg sodium · ${round(normalized.sugars * item.servings, 1)}g sugars"><span>Calories</span>${formatNumber(normalized.calories * item.servings)}</div>
          <div class="food-nutrient hover-info" data-tip="Protein builds & repairs muscle and keeps you full. This portion: ${round(normalized.protein * item.servings, 1)}g"><span>Protein</span>${round(normalized.protein * item.servings, 1)}g</div>
          <div class="food-nutrient hover-info" data-tip="Carbohydrates are your body's main energy source. This portion: ${round(normalized.carbs * item.servings, 1)}g (${round(normalized.fiber * item.servings, 1)}g fiber)"><span>Carbs</span>${round(normalized.carbs * item.servings, 1)}g</div>
          <div class="food-nutrient hover-info" data-tip="Fat supports hormones & vitamin absorption. This portion: ${round(normalized.fat * item.servings, 1)}g (${round(normalized.saturatedFat * item.servings, 1)}g saturated)"><span>Fat</span>${round(normalized.fat * item.servings, 1)}g</div>
          <div class="food-actions"><button class="food-delete" data-delete-entry="${item.entryId}" aria-label="Remove ${escapeHtml(item.name)}"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M8 7l1 13h6l1-13"/></svg></button></div>
        </div>`;
      }).join("") : `<div class="empty-meal">Nothing logged yet. <button data-add-meal="${meal}">Add food</button></div>`;
      const isOpen = openMealLabels.has(meal);
      const mealLabel = mealItems.length ? `<div class="meal-nf-wrap">
          <button type="button" class="meal-nf-toggle" data-meal-nf="${meal}" aria-expanded="${isOpen}">
            <svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM4 9h16M8 13h8M8 16.5h5"/></svg>
            <span>Nutrition Facts</span><em>${meal} total</em>
            <svg class="chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="meal-nf" data-meal-nf-panel="${meal}"${isOpen ? "" : " hidden"}>${FDA(nutritionOf(mealItems), { title: "Nutrition Facts", sizeLabel: "Meal total", servingSize: `${meal} · ${mealItems.length} item${mealItems.length === 1 ? "" : "s"}`, variant: "compact", estimated: true })}</div>
        </div>` : "";
      const mealTip = mealItems.length ? `${meal} total — ${formatNumber(totals.calories)} kcal · P ${round(totals.protein, 1)}g · C ${round(totals.carbs, 1)}g · F ${round(totals.fat, 1)}g · ${round(totals.sodium)}mg sodium · ${round(totals.sugars, 1)}g sugars` : `No ${meal.toLowerCase()} logged yet — click + to add.`;
      return `<article class="meal-group" data-meal-group="${meal}" data-filled="${filled}">
        <div class="meal-group-header hover-info" data-tip="${mealTip}">
          <div class="meal-title"><span class="meal-glyph meal-glyph-${meal.toLowerCase()}">${diaryMealIcon(meal, filled)}</span><div><h3>${meal}</h3><span>${MEAL_META[meal].time} · ${mealItems.length} item${mealItems.length === 1 ? "" : "s"}</span></div></div>
          <div class="meal-total"><strong>${formatNumber(totals.calories)}</strong><span>kcal</span></div>
          <button class="add-meal-button" data-add-meal="${meal}" aria-label="Add to ${meal}"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
        </div>${rows}${mealLabel}</article>`;
    }).join("");
    $$("[data-add-meal]").forEach(button => button.addEventListener("click", () => openFoodModal(button.dataset.addMeal)));
    $$("[data-edit-entry]").forEach(row => row.addEventListener("click", event => { if (!event.target.closest("[data-delete-entry]")) openEntryEditor(row.dataset.editEntry); }));
    $$("[data-delete-entry]").forEach(button => button.addEventListener("click", event => { event.stopPropagation(); deleteEntry(button.dataset.deleteEntry); }));
    $$("[data-meal-nf]").forEach(button => button.addEventListener("click", event => {
      event.stopPropagation();
      const meal = button.dataset.mealNf, panel = $(`[data-meal-nf-panel="${meal}"]`), willOpen = panel.hidden;
      panel.hidden = !willOpen; button.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) openMealLabels.add(meal); else openMealLabels.delete(meal);
    }));
  }

  function renderWater(animate = false) {
    const day = getDay();
    const goal = state.goals.water || 8;
    $("#waterCups").innerHTML = Array.from({ length: goal }, (_, index) => `<button class="water-cup ${index < day.water ? "filled" : ""}" data-water="${index + 1}" aria-label="Set water to ${index + 1} glasses"></button>`).join("");
    $(".water-section").dataset.filled = String(day.water > 0);
    if (animate) $(`[data-water="${day.water}"]`)?.classList.add("foody-water-fill");
    $("#waterTotal").textContent = day.water;
    $(".water-total span").textContent = ` / ${goal} glasses`;
    $$("[data-water]").forEach(cup => cup.addEventListener("click", () => { const previous = day.water; day.water = day.water === Number(cup.dataset.water) ? Number(cup.dataset.water) - 1 : Number(cup.dataset.water); saveState(); renderWater(day.water > previous); }));
  }

  function renderWeekDots() {
    const labels = ["M", "T", "W", "T", "F", "S", "S"];
    const now = new Date();
    const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const today = todayIso();
    $("#weekDots").innerHTML = labels.map((label, index) => {
      const date = new Date(monday); date.setDate(monday.getDate() + index);
      const key = iso(date), hasLog = key <= today && hasMealLog(key);
      return `<span class="day-dot ${hasLog ? "logged" : ""}"><i>${hasLog ? "✓" : date.getDate()}</i>${label}</span>`;
    }).join("");
    const streak = calculateStreak();
    $("#streakCount").textContent = `${streak} day streak`;
    renderFoody(today, streak);
  }
  function hasMealLog(date) {
    return Boolean(state.entries[date]?.items?.some(item => !item.planned));
  }
  function loggedMeals(date) {
    return new Set((state.entries[date]?.items || []).filter(item => !item.planned).map(item => item.meal));
  }
  function calculateStreak() { return streakDates().size; }

  function renderFoody(today, streak) {
    const card = $("#foodyCard");
    const meals = selectedDate <= today ? loggedMeals(selectedDate) : new Set();
    $("#todayView").dataset.meals = String(meals.size);
    card.hidden = selectedDate !== today;
    if (card.hidden) return;
    const logged = hasMealLog(today);
    $("#foodyTitle").textContent = streak ? `${streak}-day streak` : "Check in with Foody";
    $("#foodyMessage").textContent = meals.size === MEALS.length ? "I’m full of food data! Look how colorful your diary got."
      : logged ? "Om nom nom. That’s good data! I’m here whenever you log again."
      : streak ? "Feeeeed me! Log a meal to keep your streak going." : "I eat food data. Log a meal and see what happens.";
    $("#foodyBites").innerHTML = MEALS.map(meal => `<span class="foody-bite" data-filled="${meals.has(meal)}" title="${meal}">
      ${diaryMealIcon(meal, meals.has(meal))}<span>${meal}</span>${meals.has(meal) ? '<b aria-label="logged">✓</b>' : ''}</span>`).join("");
    $("#foodyLog").textContent = logged ? "Log another meal" : "Log a meal";
    $("#foodyDays").innerHTML = Array.from({ length: 7 }, (_, index) => {
      const key = addDays(today, index - 6);
      const date = new Date(`${key}T12:00:00`);
      const done = hasMealLog(key);
      const label = date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
      return `<li aria-label="${escapeHtml(label)}: ${done ? "meal logged" : "no meal logged"}"${key === today ? ' aria-current="date"' : ''}>
        <span aria-hidden="true">${date.toLocaleDateString(undefined, { weekday: "narrow" })}</span>
        <i class="${done ? "checked" : ""}" aria-hidden="true">${done ? "✓" : date.getDate()}</i>
      </li>`;
    }).join("");
  }
  let foodyAnimation;
  let foodyNudgeAt = 0;
  const foodyRemindersKey = () => `foodlog.foody.reminders.${getSession()?.user?.id || "guest"}`;
  function foodyRemindersOn() {
    try { return localStorage.getItem(foodyRemindersKey()) !== "muted"; }
    catch { return true; }
  }
  function renderFoodyReminderControl() {
    const on = foodyRemindersOn();
    const button = $("#foodyReminders");
    button.textContent = on ? "Mute Foody" : "Unmute Foody";
    button.setAttribute("aria-pressed", String(on));
  }
  function setFoodyReminders(on) {
    try { localStorage.setItem(foodyRemindersKey(), on ? "on" : "muted"); }
    catch { return; }
    $("#foodyNudge").hidden = true;
    foodyNudgeAt = on ? Date.now() + 60_000 : 0;
    renderFoodyReminderControl();
  }
  function checkFoodyReminder() {
    if (!foodyRemindersOn() || !foodyNudgeAt || Date.now() < foodyNudgeAt ||
        document.hidden || $("#appShell").classList.contains("app-hidden") ||
        document.querySelector("dialog[open],.modal-backdrop.open")) return;
    const meal = mealForCurrentTime(), hour = new Date().getHours();
    if (hour < 7 || hour > 21 || loggedMeals(todayIso()).has(meal)) {
      $("#foodyNudge").hidden = true;
      return;
    }
    const nudge = $("#foodyNudge");
    if (!nudge.hidden) return;
    nudge.hidden = false;
    foodyNudgeAt = Date.now() + 60 * 60_000;
    $("#foodyNudgeMessage").textContent = "I know you’ve eaten. I need food too! Feed me your food log.";
  }
  function openFoodyLog() {
    $("#foodyNudge").hidden = true;
    foodyNudgeAt = Date.now() + 30 * 60_000;
    if (selectedDate !== todayIso()) { selectedDate = todayIso(); renderDate(); renderDashboard(); }
    openFoodModal(mealForCurrentTime());
  }
  function animateFoody(animation) {
    const card = $("#foodyCard");
    clearTimeout(foodyAnimation);
    card.removeAttribute("data-motion");
    requestAnimationFrame(() => {
      card.dataset.motion = animation;
      foodyAnimation = setTimeout(() => card.removeAttribute("data-motion"), 1000);
    });
  }
  function greetFoody() {
    const user = getSession()?.user?.id;
    if ($("#foodyCard").hidden || $("#appShell").classList.contains("app-hidden")) return;
    renderFoodyReminderControl();
    if (!foodyNudgeAt) foodyNudgeAt = Date.now() + 4 * 60_000;
    if (!user) return;
    const key = `foodlog.foody.${user}`;
    try {
      const today = todayIso();
      if (sessionStorage.getItem(key) === today) return;
      sessionStorage.setItem(key, today);
    } catch { /* The diary still works without session storage. */ }
    animateFoody("greeting");
  }
  function finishFoodLog(wasLogged, meal) {
    if (selectedDate !== todayIso() || !hasMealLog(selectedDate)) return;
    const streak = calculateStreak();
    $("#foodyAnnouncement").textContent = wasLogged ? "" : `Foody says: ${streak}-day streak!`;
    $("#foodyNudge").hidden = true;
    foodyNudgeAt = Date.now() + 30 * 60_000;
    animateFoody(loggedMeals(selectedDate).size === MEALS.length ? "full" : wasLogged ? "meal" : "streak");
    const meals = meal ? [meal] : [...loggedMeals(selectedDate)];
    meals.forEach(name => {
      $$(`[data-meal-group="${name}"][data-filled="true"], [data-jump-meal="${name}"][data-filled="true"]`)
        .forEach(element => element.classList.add("foody-new-meal"));
    });
    $(".summary-grid").classList.remove("foody-nourished");
    requestAnimationFrame(() => $(".summary-grid").classList.add("foody-nourished"));
  }

  let foodTab = "recent";
  let myFoods = [];
  const mediaImg = name => (window.FOODLOG_DATA && window.FOODLOG_DATA.imageFor && window.FOODLOG_DATA.imageFor(name)) || "";
  const mediaEmoji = (name, category) => (window.FOODLOG_DATA && window.FOODLOG_DATA.emojiFor && window.FOODLOG_DATA.emojiFor(name, category)) || "🍽️";
  function thumbFor(food) {
    const img = food.photo || mediaImg(food.name);
    if (img) return `<img src="${img}" alt="">`;
    return `<span class="result-emoji">${escapeHtml(food.emoji || mediaEmoji(food.name, food.category))}</span>`;
  }

  function openFoodModal(meal = mealForCurrentTime()) {
    selectedMeal = meal; renderMealSelector(); $("#foodSearchInput").value = "";
    const inline = $("#inlineDescribeInput"); if (inline) inline.value = "";
    foodTab = computeMyFoods("recent").length ? "recent" : "all";
    renderFoodTabs(); renderFoodResults(""); openModal("#foodModal"); setTimeout(() => (inline || $("#foodSearchInput")).focus(), 50);
  }
  function renderMealSelector() {
    const entries=currentItems().filter(it=>it.meal===selectedMeal);
    $("#foodModalTitle").textContent="Add to "+selectedMeal.toLowerCase();
    $("#entryMealSummary").textContent=selectedDate+" · "+entries.length+" logged · "+formatNumber(nutritionOf(entries).calories)+" kcal";
    $("#mealSelector").innerHTML = MEALS.map(meal => `<button class="meal-choice ${meal === selectedMeal ? "active" : ""}" data-select-meal="${meal}">${meal}</button>`).join("");
    $$("[data-select-meal]").forEach(button => button.addEventListener("click", () => { selectedMeal = button.dataset.selectMeal; renderMealSelector(); }));
  }
  function renderFoodTabs() {
    const el = $("#foodTabs"); if (!el) return;
    $$("[data-food-tab]", el).forEach(button => button.classList.toggle("active", button.dataset.foodTab === foodTab));
  }
  function computeMyFoods(kind) {
    const map = new Map();
    Object.keys(state.entries).sort((a, b) => b.localeCompare(a)).forEach(date => {
      (state.entries[date].items || []).forEach(item => {
        const key = `${item.id || ""}|${item.name}|${item.serving}`;
        if (!map.has(key)) map.set(key, { food: item, count: 0, lastDate: date });
        const rec = map.get(key); rec.count += 1; if (date > rec.lastDate) rec.lastDate = date;
      });
    });
    const arr = [...map.values()];
    if (kind === "frequent") arr.sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate));
    else arr.sort((a, b) => b.lastDate.localeCompare(a.lastDate));
    return arr.slice(0, 30);
  }
  function foodRowHtml(food) {
    return `<button class="result-row has-thumb" data-food-id="${food.id}">
      <span class="result-thumb">${thumbFor(food)}</span>
      <span class="result-name"><strong>${escapeHtml(food.name)}</strong><span>${escapeHtml(food.serving)} · ${escapeHtml(food.category)}</span></span>
      <span class="result-macro">P ${round(food.protein, 1)} · C ${round(food.carbs, 1)} · F ${round(food.fat, 1)}</span>
      <span class="result-calories">${round(food.calories)}<span>kcal</span></span></button>`;
  }
  function renderFoodResults(query) {
    const words = (query || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
    const tabsEl = $("#foodTabs");
    if (words.length) {
      if (tabsEl) tabsEl.style.display = "none";
      const foods = allFoods().filter(food => words.every(word => `${food.name} ${food.category} ${food.serving}`.toLowerCase().includes(word))).slice(0, 25);
      $("#foodResults").innerHTML = foods.length ? foods.map(foodRowHtml).join("") : `<div class="no-results">No foods match "${escapeHtml(query)}". Try the global database or create a custom food.</div>`;
      $$("[data-food-id]", $("#foodResults")).forEach(row => row.addEventListener("click", () => selectFood(row.dataset.foodId)));
      return;
    }
    if (tabsEl) tabsEl.style.display = "";
    if (foodTab === "all") {
      const foods = allFoods().slice(0, 60);
      $("#foodResults").innerHTML = foods.map(foodRowHtml).join("");
      $$("[data-food-id]", $("#foodResults")).forEach(row => row.addEventListener("click", () => selectFood(row.dataset.foodId)));
      return;
    }
    myFoods = computeMyFoods(foodTab);
    if (!myFoods.length) {
      $("#foodResults").innerHTML = `<div class="no-results">No ${foodTab === "frequent" ? "frequently" : "recently"}-logged foods yet.<br>Log a few meals and they'll appear here for one-tap adding.</div>`;
      return;
    }
    $("#foodResults").innerHTML = myFoods.map((rec, index) => {
      const food = rec.food;
      const meta = foodTab === "frequent" ? `Logged ${rec.count}×` : `Last ${new Date(`${rec.lastDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
      return `<button class="result-row has-thumb" data-myfood-i="${index}">
        <span class="result-thumb">${thumbFor(food)}</span>
        <span class="result-name"><strong>${escapeHtml(food.name)}</strong><span>${escapeHtml(food.serving)} · ${meta}</span></span>
        <span class="result-macro">P ${round(food.protein, 1)} · C ${round(food.carbs, 1)} · F ${round(food.fat, 1)}</span>
        <span class="result-calories">${round(food.calories)}<span>kcal</span></span></button>`;
    }).join("");
    $$("[data-myfood-i]", $("#foodResults")).forEach(row => row.addEventListener("click", () => openPortionFor(myFoods[Number(row.dataset.myfoodI)].food)));
  }
  function openPortionFor(food) {
    if (!food) return;
    selectedFood = normalizeFood({ ...food });
    pendingPhoto = ""; updatePhotoPreview("#portionPhotoPreview", "");
    $("#portionTitle").textContent = selectedFood.name;
    $("#portionSummary").innerHTML = `<span class="portion-thumb">${thumbFor(selectedFood)}</span><span><strong>${escapeHtml(selectedFood.name)}</strong><span>${escapeHtml(selectedFood.serving)} · ${escapeHtml(selectedFood.category)} · ${escapeHtml(selectedFood.source || "Personal database")}</span></span>`;
    $("#portionMeal").innerHTML = MEALS.map(meal => `<option ${meal === selectedMeal ? "selected" : ""}>${meal}</option>`).join("");
    $("#servingAmount").value = 1; renderNutritionPreview(); openModal("#portionModal");
  }
  function selectFood(foodId) { openPortionFor(findFood(foodId)); }
  function renderNutritionPreview() {
    if (!selectedFood) return; const servings = Number($("#servingAmount").value || 1);
    $("#nutritionPreview").innerHTML = FDA(scaledNutrients(selectedFood, servings), { servingSize: `${round(servings, 2)} × ${selectedFood.serving}`, estimated: !!selectedFood.estimated });
  }
  function stepServing(kind, dir) {
    const input = kind === "entry" ? $("#entryServings") : $("#servingAmount");
    if (!input) return;
    input.value = clamp(round(Number(input.value || 1) + dir * 0.5, 2), 0.1, 50);
    if (kind === "entry") renderEntryLabel(); else renderNutritionPreview();
  }
  function addSelectedFood(event) {
    event.preventDefault(); if (!selectedFood) return;
    const meal = $("#portionMeal").value;
    const planned = selectedDate > todayIso(), wasLogged = hasMealLog(selectedDate);
    getDay().items.push({ ...selectedFood, entryId: `entry-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, meal, servings: Number($("#servingAmount").value), photo: pendingPhoto, planned });
    saveState(); closeModal("#portionModal"); renderDashboard(); finishFoodLog(wasLogged, meal); toast(planned ? "Meal planned" : "Food logged", `${selectedFood.name} was added to ${meal.toLowerCase()}${planned ? ` on ${new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric"})}` : ""}.`);
  }

  function renderEntryLabel() {
    if (!editingEntryItem) return;
    const servings = Number($("#entryServings").value || editingEntryItem.servings || 1);
    $("#entryMicroSummary").innerHTML = FDA(scaledNutrients(editingEntryItem, servings), { servingSize: `${round(servings, 2)} × ${editingEntryItem.serving}`, estimated: !!editingEntryItem.estimated });
  }
  function openEntryEditor(entryId) {
    const item = currentItems().find(entry => entry.entryId === entryId); if (!item) return;
    editingEntryPhoto = item.photo || ""; editingEntryItem = item;
    $("#entryId").value = entryId; $("#entryTitle").textContent = item.name; $("#entryServings").value = item.servings;
    $("#entryMeal").innerHTML = MEALS.map(meal => `<option ${meal === item.meal ? "selected" : ""}>${meal}</option>`).join("");
    updatePhotoPreview("#entryPhotoPreview", editingEntryPhoto, "No meal photo");
    renderEntryLabel();
    openModal("#entryModal");
  }
  function saveEntry(event) {
    event.preventDefault(); const item = currentItems().find(entry => entry.entryId === $("#entryId").value); if (!item) return;
    item.servings = Number($("#entryServings").value); item.meal = $("#entryMeal").value; item.photo = editingEntryPhoto;
    saveState(); closeModal("#entryModal"); renderDashboard(); toast("Entry updated", `${item.name} was saved.`);
  }
  function deleteEntry(entryId, close = false) {
    const day = getDay(); const item = day.items.find(entry => entry.entryId === entryId);
    day.items = day.items.filter(entry => entry.entryId !== entryId); saveState(); if (close) closeModal("#entryModal"); renderDashboard(); toast("Item removed", item ? `${item.name} was removed from the log.` : "The item was removed.");
  }

  async function compressImage(file) {
    if (!file) return "";
    const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    const image = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = dataUrl; });
    const max = 900, scale = Math.min(1, max / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas"); canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .72);
  }
  function updatePhotoPreview(selector, photo, empty = "No photo") { $(selector).innerHTML = photo ? `<img src="${photo}" alt="Meal photo">` : `<span>${empty}</span>`; }
  async function handlePhoto(input, target) {
    if (!input.files?.[0]) return;
    try {
      const photo = await compressImage(input.files[0]);
      if (target === "portion") { pendingPhoto = photo; updatePhotoPreview("#portionPhotoPreview", photo); }
      else { editingEntryPhoto = photo; updatePhotoPreview("#entryPhotoPreview", photo, "No meal photo"); }
    } catch { toast("Photo could not be read", "Try another JPG, PNG, or camera photo."); }
    input.value = "";
  }

  function copyYesterday() {
    const source = state.entries[addDays(selectedDate, -1)]; if (!source?.items?.length) return toast("Nothing to copy", "The previous day has no logged meals.");
    const copies = source.items.map(item => ({ ...item, entryId: `entry-${Date.now()}-${Math.random().toString(36).slice(2,8)}`, planned: selectedDate > todayIso() }));
    const wasLogged = hasMealLog(selectedDate);
    getDay().items.push(...copies); saveState(); renderDashboard(); finishFoodLog(wasLogged); toast("Yesterday copied", `${copies.length} items were added to this day.`);
  }

  function startOfWeek(dateString) {
    const date = new Date(`${dateString}T12:00:00`);
    const sundayStart = state.profile.weekStart === "sunday";
    const offset = sundayStart ? date.getDay() : (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - offset);
    return iso(date);
  }

  function renderCalendar() {
    const anchor = new Date(`${calendarAnchor}T12:00:00`);
    const weekdays = state.profile.weekStart === "sunday" ? ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"] : ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
    let dates = [];
    if (calendarMode === "week") {
      const start = startOfWeek(calendarAnchor);
      dates = Array.from({ length: 7 }, (_, index) => addDays(start, index));
      const end = addDays(start, 6);
      $("#calendarLabel").textContent = `${new Date(`${start}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric"})} – ${new Date(`${end}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}`;
    } else {
      const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12);
      const gridStart = startOfWeek(iso(monthStart));
      dates = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
      $("#calendarLabel").textContent = anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    $("#calendarBoard").innerHTML = `<div class="calendar-weekdays">${weekdays.map(day => `<span>${day}</span>`).join("")}</div><div class="${calendarMode === "week" ? "calendar-week-view" : "calendar-grid"}">${dates.map(date => calendarDayHtml(date, anchor)).join("")}</div>`;
    $$("[data-calendar-date]").forEach(button => button.addEventListener("click", () => openCalendarDate(button.dataset.calendarDate)));
    $$("#calendarModeTabs button").forEach(button => button.classList.toggle("active", button.dataset.calendarMode === calendarMode));
  }

  function calendarDayHtml(dateString, anchor) {
    const date = new Date(`${dateString}T12:00:00`);
    const day = state.entries[dateString] || { items: [], water: 0 };
    const totals = nutritionOf(day.items || []);
    const future = dateString > todayIso();
    const plannedCount = (day.items || []).filter(item => item.planned || future).length;
    const outside = calendarMode === "month" && date.getMonth() !== anchor.getMonth();
    const classes = ["calendar-day", outside ? "outside" : "", dateString === todayIso() ? "today" : "", future ? "future" : ""].filter(Boolean).join(" ");
    const mealPreview = calendarMode === "week" ? `<div class="calendar-week-meals">${(day.items || []).slice(0,6).map(item => `<div class="calendar-week-meal"><b>${escapeHtml(item.name)}</b><span>${item.meal}${future || item.planned ? " · planned" : ""}</span></div>`).join("")}</div>` : "";
    return `<button class="${classes}" data-calendar-date="${dateString}">
      <span class="calendar-date-number">${date.getDate()}${dateString === todayIso() ? "<em>Today</em>" : future && plannedCount ? "<em>Plan</em>" : ""}</span>
      <span class="calendar-day-summary"><strong>${totals.calories ? formatNumber(totals.calories) : "—"}</strong><span>${totals.calories ? "kcal" : future ? "Plan meals" : "No log"}</span></span>
      ${mealPreview}
      <span class="calendar-day-dots">${(day.items || []).slice(0,4).map(() => `<i class="${future ? "planned" : ""}"></i>`).join("")}</span>
    </button>`;
  }

  function openCalendarDate(date) {
    selectedDate = date;
    switchView("today");
    renderDate();
    renderDashboard();
  }

  function shiftCalendar(amount) {
    const date = new Date(`${calendarAnchor}T12:00:00`);
    if (calendarMode === "week") date.setDate(date.getDate() + amount * 7);
    else date.setMonth(date.getMonth() + amount);
    calendarAnchor = iso(date);
    renderCalendar();
  }

  // ---- Weekly & Monthly overview views ----
  function rangeDays(startIso, count) { return Array.from({ length: count }, (_, i) => addDays(startIso, i)); }
  function dayData(ds) {
    const day = state.entries[ds] || { items: [], water: 0 };
    const items = day.items || [];
    const totals = nutritionOf(items);
    return { ds, day, items, totals, score: items.length ? qualityScore(totals, items) : 0 };
  }
  function shiftMonthIso(ds, amount) { const d = new Date(`${ds}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() + amount); return iso(d); }
  function periodMacroRows(n, goals) {
    return [["protein", "Protein"], ["carbs", "Carbs"], ["fat", "Fat"], ["fiber", "Fiber"]].map(([key, label]) => {
      const value = n[key] || 0, goal = goals[key] || 1, pct = clamp(value / goal * 100, 0, 100);
      return `<div class="pmac"><div class="pmac-top"><span><i class="macro-symbol ${key}"></i>${label}</span><strong>${formatNumber(value)} / ${formatNumber(goal)}g</strong></div><div class="pmac-track"><i style="width:${pct}%"></i></div></div>`;
    }).join("");
  }
  function periodMealSplit(items) {
    const rows = MEALS.map(meal => ({ meal, t: nutritionOf(items.filter(item => item.meal === meal)) }));
    const max = Math.max(1, ...rows.map(row => row.t.calories));
    const totalCal = rows.reduce((sum, row) => sum + row.t.calories, 0) || 1;
    return rows.map(row => `<li class="psplit-row hover-info" data-tip="${row.meal}: ${formatNumber(row.t.calories)} kcal · P ${round(row.t.protein, 1)}g · C ${round(row.t.carbs, 1)}g · F ${round(row.t.fat, 1)}g">
      <span class="psplit-ic meal-glyph-${row.meal.toLowerCase()}">${MEAL_META[row.meal].icon}</span>
      <span class="psplit-copy"><strong>${row.meal}</strong><span>${Math.round(row.t.calories / totalCal * 100)}% of calories</span></span>
      <span class="psplit-bar" aria-hidden="true"><i style="width:${Math.max(3, row.t.calories / max * 100)}%"></i></span>
      <strong class="psplit-kcal">${formatNumber(row.t.calories)}<em>kcal</em></strong>
    </li>`).join("");
  }
  function periodTopFoods(items, limit = 6) {
    const map = new Map();
    items.forEach(item => {
      const key = item.name;
      if (!map.has(key)) map.set(key, { name: item.name, category: item.category, emoji: item.emoji, count: 0, kcal: 0 });
      const rec = map.get(key), servings = Number(item.servings || 1);
      rec.count += 1; rec.kcal += (Number(item.calories) || 0) * servings;
    });
    const arr = [...map.values()].sort((a, b) => b.count - a.count || b.kcal - a.kcal).slice(0, limit);
    if (!arr.length) return `<p class="period-empty">No foods logged in this period yet.</p>`;
    return `<ul class="ptop">` + arr.map(food => {
      const img = mediaImg(food.name);
      const thumb = img ? `<img src="${img}" alt="">` : `<span>${escapeHtml(food.emoji || mediaEmoji(food.name, food.category))}</span>`;
      return `<li class="ptop-row"><span class="ptop-thumb">${thumb}</span><span class="ptop-copy"><strong>${escapeHtml(food.name)}</strong><span>Logged ${food.count}×</span></span><strong class="ptop-kcal">${formatNumber(food.kcal)}<em>kcal</em></strong></li>`;
    }).join("") + `</ul>`;
  }
  function bindPeriodDayLinks(root) {
    $$(`${root} [data-open-date]`).forEach(button => button.addEventListener("click", () => {
      if (button.disabled) return;
      selectedDate = button.dataset.openDate; switchView("today"); renderDate(); renderDashboard();
    }));
  }

  function weekIsCurrent() { return startOfWeek(weekAnchor) === startOfWeek(todayIso()); }
  function renderWeekly() {
    const goals = state.goals;
    const startIso = startOfWeek(weekAnchor), endIso = addDays(startIso, 6);
    const days = rangeDays(startIso, 7).map(dayData);
    const logged = days.filter(day => day.totals.calories > 0);
    const allItems = logged.flatMap(day => day.items);
    const totals = nutritionOf(allItems);
    const divisor = logged.length || 1;
    const avg = Object.fromEntries(NUTRIENTS.map(key => [key, totals[key] / divisor]));
    const avgScore = logged.length ? Math.round(logged.reduce((sum, day) => sum + day.score, 0) / logged.length) : 0;
    const onTarget = logged.filter(day => Math.abs(day.totals.calories - goals.calories) <= goals.calories * 0.12).length;
    const goalMax = Math.max(goals.calories * 1.1, ...days.map(day => day.totals.calories), 1);
    const ringPct = clamp(avg.calories / (goals.calories || 1), 0, 1);
    const startD = new Date(`${startIso}T12:00:00`), endD = new Date(`${endIso}T12:00:00`);
    const rangeText = weekIsCurrent() ? "This week" : `${startD.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${endD.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
    $("#weekLabel").textContent = rangeText;
    $("#weekToday").hidden = weekIsCurrent();
    const strip = days.map(day => {
      const date = new Date(`${day.ds}T12:00:00`);
      const cal = day.totals.calories;
      const height = cal ? clamp(cal / goalMax * 100, 6, 100) : 2;
      const status = cal ? (Math.abs(cal - goals.calories) <= goals.calories * 0.12 ? "ontarget" : "logged") : "empty";
      const isToday = day.ds === todayIso();
      return `<button class="wk-day ${status} ${isToday ? "today" : ""}" data-open-date="${day.ds}" title="${date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}">
        <span class="wk-day-name">${date.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 3)}</span>
        <span class="wk-day-num">${date.getDate()}</span>
        <span class="wk-bar"><i style="height:${height}%"></i></span>
        <span class="wk-cal">${cal ? formatNumber(cal) : "—"}</span>
        <span class="wk-items">${day.items.length ? `${day.items.length} item${day.items.length === 1 ? "" : "s"}` : "no log"}</span>
      </button>`;
    }).join("");
    const stats = [
      ["Days logged", `${logged.length}/7`],
      ["Avg score", `${avgScore}`],
      ["Total meals", `${allItems.length}`],
      ["On target", `${onTarget} day${onTarget === 1 ? "" : "s"}`],
      ["Streak", `${calculateStreak()}`]
    ];
    $("#weeklyBody").innerHTML = `
      <section class="period-hero">
        <div class="period-ring-card">
          <div class="period-ring" style="--p:${Math.round(ringPct * 360)}deg"><div class="period-ring-in"><strong>${formatNumber(avg.calories)}</strong><span>avg kcal / day</span></div></div>
          <div class="period-ring-foot"><span>Goal ${formatNumber(goals.calories)} kcal</span><span>${Math.round(ringPct * 100)}% of daily goal</span></div>
        </div>
        <div class="period-stats">${stats.map(([label, value]) => `<div class="period-stat"><span>${label}</span><strong>${value}</strong></div>`).join("")}</div>
      </section>
      <section class="wk-strip-card"><p class="period-sub">Daily calories across the week — tap a day to open it</p><div class="wk-strip">${strip}</div></section>
      <section class="period-panel">
        <div class="period-panel-main">
          <div class="period-sec"><h3>Average macros / logged day</h3><div class="pmac-list">${periodMacroRows(avg, goals)}</div></div>
          <div class="period-sec"><h3>Where your calories came from</h3><ul class="psplit">${periodMealSplit(allItems)}</ul></div>
          <div class="period-sec"><h3>Top foods this week</h3>${periodTopFoods(allItems)}</div>
        </div>
        <div class="period-panel-label">
          <p class="period-sub">Weekly Nutrition Facts</p>
          ${FDA(avg, { title: "Nutrition Facts", servings: `Average of ${logged.length} logged day${logged.length === 1 ? "" : "s"}`, sizeLabel: "Per day (avg)", servingSize: rangeText, estimated: true })}
        </div>
      </section>`;
    bindPeriodDayLinks("#weeklyBody");
  }

  function monthIsCurrent() { const a = new Date(`${monthAnchor}T12:00:00`), t = new Date(); return a.getFullYear() === t.getFullYear() && a.getMonth() === t.getMonth(); }
  function renderMonthly() {
    const goals = state.goals;
    const anchor = new Date(`${monthAnchor}T12:00:00`), y = anchor.getFullYear(), m = anchor.getMonth();
    const monthStart = new Date(y, m, 1, 12), monthEnd = new Date(y, m + 1, 0, 12);
    const monthIsos = []; for (let d = new Date(monthStart); d <= monthEnd; d.setDate(d.getDate() + 1)) monthIsos.push(iso(d));
    const monthDays = monthIsos.map(dayData);
    const logged = monthDays.filter(day => day.totals.calories > 0);
    const allItems = logged.flatMap(day => day.items);
    const totals = nutritionOf(allItems);
    const divisor = logged.length || 1;
    const avg = Object.fromEntries(NUTRIENTS.map(key => [key, totals[key] / divisor]));
    const avgScore = logged.length ? Math.round(logged.reduce((sum, day) => sum + day.score, 0) / logged.length) : 0;
    const onTarget = logged.filter(day => Math.abs(day.totals.calories - goals.calories) <= goals.calories * 0.12).length;
    let longest = 0, run = 0;
    monthDays.forEach(day => { if (day.totals.calories > 0) { run++; longest = Math.max(longest, run); } else run = 0; });
    const monthText = monthIsCurrent() ? "This month" : anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    $("#monthLabel").textContent = monthText;
    $("#monthToday").hidden = monthIsCurrent();
    const weekdays = state.profile.weekStart === "sunday" ? ["S", "M", "T", "W", "T", "F", "S"] : ["M", "T", "W", "T", "F", "S", "S"];
    const gridStart = startOfWeek(iso(monthStart));
    const cells = rangeDays(gridStart, 42);
    const heat = cells.map(ds => {
      const date = new Date(`${ds}T12:00:00`), dd = dayData(ds), cal = dd.totals.calories;
      const outside = date.getMonth() !== m, future = ds > todayIso();
      const intensity = clamp(cal / (goals.calories || 2000), 0, 1.3);
      const bg = cal ? `background:rgba(29,107,66,${round(0.16 + intensity * 0.55, 2)});` : "";
      const on = cal && Math.abs(cal - goals.calories) <= goals.calories * 0.12;
      const cls = ["mo-cell", outside ? "outside" : "", future ? "future" : "", ds === todayIso() ? "today" : "", cal ? "has" : "", on ? "ontarget" : ""].filter(Boolean).join(" ");
      return `<button class="${cls}" style="${bg}" data-open-date="${ds}"${future && !cal ? " disabled" : ""} title="${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}${cal ? ` · ${formatNumber(cal)} kcal` : ""}">
        <span class="mo-num">${date.getDate()}</span><span class="mo-cal">${cal ? formatNumber(cal) : ""}</span>
      </button>`;
    }).join("");
    const stats = [
      ["Avg kcal/day", formatNumber(avg.calories)],
      ["Days logged", `${logged.length}/${monthDays.length}`],
      ["Longest streak", `${longest}`],
      ["Total meals", `${allItems.length}`],
      ["Avg score", `${avgScore}`],
      ["On target", `${onTarget} day${onTarget === 1 ? "" : "s"}`]
    ];
    $("#monthlyBody").innerHTML = `
      <section class="period-stats month-stats">${stats.map(([label, value]) => `<div class="period-stat"><span>${label}</span><strong>${value}</strong></div>`).join("")}</section>
      <section class="mo-heat-card">
        <p class="period-sub">Calorie heatmap — darker means closer to or above your daily goal. Tap a day to open it.</p>
        <div class="mo-weekdays">${weekdays.map(day => `<span>${day}</span>`).join("")}</div>
        <div class="mo-grid">${heat}</div>
        <div class="mo-legend"><span>Less</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>More</span><em class="mo-legend-on">On-target day</em></div>
      </section>
      <section class="period-panel">
        <div class="period-panel-main">
          <div class="period-sec"><h3>Average macros / logged day</h3><div class="pmac-list">${periodMacroRows(avg, goals)}</div></div>
          <div class="period-sec"><h3>Where your calories came from</h3><ul class="psplit">${periodMealSplit(allItems)}</ul></div>
          <div class="period-sec"><h3>Top foods this month</h3>${periodTopFoods(allItems)}</div>
        </div>
        <div class="period-panel-label">
          <p class="period-sub">Monthly Nutrition Facts</p>
          ${FDA(avg, { title: "Nutrition Facts", servings: `Average of ${logged.length} logged day${logged.length === 1 ? "" : "s"}`, sizeLabel: "Per day (avg)", servingSize: monthText, estimated: true })}
        </div>
      </section>`;
    bindPeriodDayLinks("#monthlyBody");
  }

  // ---- Rich date-picker popover (replaces the native browser calendar) ----
  let datePopAnchor = todayIso();
  function streakDates() {
    const set = new Set(), today = todayIso();
    let cursor = hasMealLog(today) ? today : addDays(today, -1);
    while (hasMealLog(cursor)) { set.add(cursor); cursor = addDays(cursor, -1); }
    return set;
  }
  function renderDatePop() {
    const weekSun = state.profile.weekStart === "sunday";
    const weekdays = weekSun ? ["S","M","T","W","T","F","S"] : ["M","T","W","T","F","S","S"];
    const anchor = new Date(`${datePopAnchor}T12:00:00`);
    const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12);
    const gridStart = startOfWeek(iso(monthStart));
    const dates = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
    const streak = streakDates();
    const today = todayIso();
    $("#datePopLabel").textContent = anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    $("#datePopStreak").textContent = calculateStreak();
    $("#datePopWeekdays").innerHTML = weekdays.map(day => `<span>${day}</span>`).join("");
    $("#datePopGrid").innerHTML = dates.map(ds => {
      const date = new Date(`${ds}T12:00:00`);
      const items = (state.entries[ds] || {}).items || [];
      const totals = nutritionOf(items);
      const outside = date.getMonth() !== anchor.getMonth();
      const future = ds > today;
      const score = items.length ? qualityScore(totals, items) : 0;
      const status = items.length ? (score >= 70 ? "ontarget" : "logged") : "";
      const cls = ["date-pop-day", outside ? "outside" : "", future ? "future" : "", ds === today ? "today" : "", ds === selectedDate ? "selected" : "", status].filter(Boolean).join(" ");
      const cal = totals.calories ? formatNumber(totals.calories) : "";
      const dot = streak.has(ds) ? `<i class="d-dot"></i>` : "";
      return `<button type="button" class="${cls}" data-pop-date="${ds}">${dot}<span class="d-num">${date.getDate()}</span><span class="d-cal">${cal}</span></button>`;
    }).join("");
    $("#datePopGrid").querySelectorAll("[data-pop-date]").forEach(button => button.addEventListener("click", () => {
      selectedDate = button.dataset.popDate; renderDate(); renderDashboard(); closeDatePop();
    }));
  }
  function openDatePop() {
    datePopAnchor = selectedDate;
    renderDatePop();
    const pop = $("#datePop"); if (!pop) return;
    pop.hidden = false;
    requestAnimationFrame(() => pop.classList.add("open"));
    setTimeout(() => document.addEventListener("click", datePopOutside), 0);
  }
  function closeDatePop() {
    const pop = $("#datePop"); if (!pop || pop.hidden) return;
    pop.classList.remove("open");
    document.removeEventListener("click", datePopOutside);
    setTimeout(() => { pop.hidden = true; }, 160);
  }
  function datePopOutside(event) {
    if (!event.target.closest("#datePop") && !event.target.closest("#dateButton")) closeDatePop();
  }
  function toggleDatePop() {
    const pop = $("#datePop"); if (!pop) return;
    if (pop.hidden) openDatePop(); else closeDatePop();
  }
  function shiftDatePop(amount) {
    const date = new Date(`${datePopAnchor}T12:00:00`);
    date.setMonth(date.getMonth() + amount);
    datePopAnchor = iso(date);
    renderDatePop();
  }

  function latestWeight() {
    return state.weights.reduce((latest,item) => !latest || item.date >= latest.date ? item : latest, null)?.weight || state.profile.currentWeight || 0;
  }

  function weekExercise() {
    const start = startOfWeek(todayIso());
    const end = addDays(start, 6);
    return state.exercises.filter(item => item.date >= start && item.date <= end);
  }

  function profileInitials() {
    return (state.profile.displayName || "My foodlog").split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase();
  }

  function renderProfilePhoto(selector, className = "") {
    const target = $(selector);
    target.innerHTML = state.profile.photo ? `<img src="${state.profile.photo}" alt="${escapeHtml(state.profile.displayName)}">` : profileInitials();
    if (className) target.className = className;
  }

  function renderProfileSummary() {
    const totals = nutritionOf(state.entries[todayIso()]?.items || []);
    const exerciseMinutes = weekExercise().reduce((sum,item) => sum + Number(item.minutes || 0), 0);
    const metrics = {
      calories: `${formatNumber(totals.calories)} kcal today`,
      remaining: `${formatNumber(Math.max(0,state.goals.calories - totals.calories))} kcal left`,
      weight: `${round(latestWeight(),1)} ${state.profile.weightUnit}`,
      exercise: `${exerciseMinutes} min this week`,
      streak: `${calculateStreak()} day streak`
    };
    $("#sidebarProfileName").textContent = state.profile.displayName || "My foodlog";
    $("#sidebarProfileMetric").textContent = metrics[state.profile.sidebarMetric] || metrics.calories;
    renderProfilePhoto("#sidebarAvatar");
  }

  function openProfile() {
    const totals = nutritionOf(state.entries[todayIso()]?.items || []);
    const exerciseMinutes = weekExercise().reduce((sum,item) => sum + Number(item.minutes || 0), 0);
    $("#profileModalName").textContent = state.profile.displayName || "My foodlog";
    $("#profileModalBio").textContent = state.profile.bio || "A private nutrition workspace.";
    $("#profileModalMeta").textContent = [state.profile.location, state.profile.primaryGoal, state.profile.foodPhilosophy].filter(Boolean).join(" · ");
    $("#profileFavoriteFood").textContent = state.profile.favoriteFood || "Not set yet";
    renderProfilePhoto("#profileModalPhoto");
    $("#profileStats").innerHTML = [
      ["Today",`${formatNumber(totals.calories)} kcal`],
      ["Weight",`${round(latestWeight(),1)} ${state.profile.weightUnit}`],
      ["Exercise",`${exerciseMinutes} min`],
      ["Goal",`${round(state.profile.goalWeight,1)} ${state.profile.weightUnit}`],
      ["Streak",`${calculateStreak()} days`],
      ["Water",`${state.entries[todayIso()]?.water || 0} glasses`]
    ].map(([label,value]) => `<div class="profile-stat"><span>${label}</span><strong>${value}</strong></div>`).join("");
    openModal("#profileModal");
  }

  function renderHealth() {
    const exercises = [...state.exercises].sort((a,b) => b.date.localeCompare(a.date));
    const weights = [...state.weights].sort((a,b) => a.date.localeCompare(b.date));
    const recentWeights = weights.slice(-12);
    const current = latestWeight();
    const first = recentWeights[0]?.weight || current;
    const delta = round(current - first,1);
    const weekly = weekExercise();
    const weeklyMinutes = weekly.reduce((sum,item) => sum + Number(item.minutes || 0), 0);
    const weeklyBurn = weekly.reduce((sum,item) => sum + Number(item.calories || 0), 0);
    $("#healthStats").innerHTML = [
      ["Current weight",`${round(current,1)} ${state.profile.weightUnit}`,"Latest logged weight"],
      ["Goal weight",`${round(state.profile.goalWeight,1)} ${state.profile.weightUnit}`,`${round(Math.abs(current-state.profile.goalWeight),1)} ${state.profile.weightUnit} away`],
      ["Exercise this week",`${weeklyMinutes} min`,`${state.profile.exerciseGoal || 0} min goal`],
      ["Calories burned",formatNumber(weeklyBurn),"Exercise estimate"]
    ].map(([label,value,note]) => `<div class="health-stat"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join("");
    $("#weightChangeBadge").textContent = `${delta > 0 ? "+" : ""}${delta} ${state.profile.weightUnit}`;
    const values = recentWeights.map(item => item.weight);
    const min = Math.min(...values, current) - 1, max = Math.max(...values, current) + 1;
    $("#weightChart").innerHTML = recentWeights.map(item => {
      const height = clamp((item.weight - min) / Math.max(1,max-min) * 85 + 10, 10, 95);
      return `<div class="weight-point"><i data-value="${round(item.weight,1)}" style="height:${height}%"></i><label>${new Date(`${item.date}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric"})}</label></div>`;
    }).join("") || `<div class="no-results">Log your first weight to start a trend.</div>`;
    const start = startOfWeek(todayIso());
    const weekDays = Array.from({length:7},(_,i)=>addDays(start,i));
    const maxMinutes = Math.max(60,...weekDays.map(date => state.exercises.filter(item => item.date === date).reduce((sum,item)=>sum+Number(item.minutes||0),0)));
    $("#exerciseWeek").innerHTML = weekDays.map(date => {
      const minutes = state.exercises.filter(item => item.date === date).reduce((sum,item)=>sum+Number(item.minutes||0),0);
      return `<div class="exercise-day"><strong>${minutes}</strong><i style="height:${Math.max(2,minutes/maxMinutes*90)}%"></i><span>${new Date(`${date}T12:00:00`).toLocaleDateString("en-US",{weekday:"short"}).slice(0,2)}</span></div>`;
    }).join("");
    $("#activityLog").innerHTML = `<div class="activity-row header"><span>Activity</span><span>Date</span><span>Duration</span><span>Notes</span><span></span></div>${exercises.slice(0,20).map(item => `<div class="activity-row"><strong>${escapeHtml(item.type)}</strong><span>${new Date(`${item.date}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric"})}</span><span>${item.minutes} min · ${formatNumber(item.calories)} kcal</span><span>${escapeHtml(item.notes || "—")}</span><button data-delete-exercise="${item.id}" aria-label="Delete ${escapeHtml(item.type)}">×</button></div>`).join("") || `<div class="no-results">No exercise logged yet.</div>`}`;
    $$("[data-delete-exercise]").forEach(button => button.addEventListener("click", () => {
      state.exercises = state.exercises.filter(item => item.id !== button.dataset.deleteExercise);
      saveState(); renderHealth(); renderProfileSummary(); toast("Exercise removed","The activity was deleted.");
    }));
  }

  function logExercise(event) {
    event.preventDefault();
    const data = new FormData(event.target);
    state.exercises.push({ id:`exercise-${Date.now()}`, type:data.get("type"), date:data.get("date"), minutes:Number(data.get("minutes")), calories:Number(data.get("calories")||0), notes:data.get("notes").trim() });
    saveState(); closeModal("#exerciseModal"); renderHealth(); renderProfileSummary(); event.target.reset(); toast("Exercise logged","Your movement is now in the weekly total.");
  }

  function logWeight(event) {
    event.preventDefault();
    const data = new FormData(event.target);
    const weight = Number(data.get("weight"));
    state.weights.push({ id:`weight-${Date.now()}`, date:data.get("date"), weight, notes:data.get("notes").trim() });
    state.profile.currentWeight = weight;
    saveState(); closeModal("#weightModal"); renderHealth(); renderProfileSummary(); event.target.reset(); toast("Weight logged",`${weight} ${state.profile.weightUnit} was saved.`);
  }

  function periodBounds(period = reportPeriod, anchor = reportAnchor) {
    const d = new Date(`${anchor}T12:00:00`), start = new Date(d), end = new Date(d);
    if (period === "week") { start.setDate(d.getDate() - ((d.getDay() + 6) % 7)); end.setTime(start.getTime()); end.setDate(start.getDate() + 6); }
    if (period === "month") { start.setDate(1); end.setMonth(start.getMonth() + 1, 0); }
    if (period === "quarter") { const q = Math.floor(d.getMonth() / 3) * 3; start.setMonth(q, 1); end.setMonth(q + 3, 0); }
    if (period === "year") { start.setMonth(0,1); end.setMonth(11,31); }
    return { start: iso(start), end: iso(end) };
  }
  function datesBetween(start, end) { const dates = []; for (let cursor = start; cursor <= end; cursor = addDays(cursor,1)) dates.push(cursor); return dates; }
  function periodDays() {
    const { start, end } = periodBounds(); return datesBetween(start, end).map(date => ({ date, day: state.entries[date] || { items: [], water: 0 }, totals: nutritionOf(state.entries[date]?.items || []) }));
  }
  function shiftPeriod(amount) {
    const d = new Date(`${reportAnchor}T12:00:00`);
    if (reportPeriod === "day") d.setDate(d.getDate() + amount);
    if (reportPeriod === "week") d.setDate(d.getDate() + amount * 7);
    if (reportPeriod === "month") d.setMonth(d.getMonth() + amount);
    if (reportPeriod === "quarter") d.setMonth(d.getMonth() + amount * 3);
    if (reportPeriod === "year") d.setFullYear(d.getFullYear() + amount);
    reportAnchor = iso(d); renderHistory();
  }
  function groupReportPoints(days) {
    if (reportPeriod === "day") {
      const day = days[0]?.day || { items: [] };
      return MEALS.map(meal => ({ label: meal.slice(0,3), value: nutritionOf(day.items.filter(item => item.meal === meal)).calories }));
    }
    if (reportPeriod === "week") return days.map(item => ({ label: new Date(`${item.date}T12:00:00`).toLocaleDateString("en-US",{weekday:"short"}).slice(0,2), value: item.totals.calories }));
    if (reportPeriod === "month") return days.map(item => ({ label: String(new Date(`${item.date}T12:00:00`).getDate()), value: item.totals.calories }));
    const groups = {};
    days.forEach(item => { const d = new Date(`${item.date}T12:00:00`); const key = `${d.getFullYear()}-${d.getMonth()}`; if (!groups[key]) groups[key] = { label: d.toLocaleDateString("en-US",{month:"short"}), values: [] }; if (item.totals.calories) groups[key].values.push(item.totals.calories); });
    return Object.values(groups).map(group => ({ label: group.label, value: group.values.length ? group.values.reduce((a,b)=>a+b,0)/group.values.length : 0 }));
  }
  function renderHistory() {
    const days = periodDays(), logged = days.filter(item => item.totals.calories > 0), divisor = logged.length || 1;
    const allItems = logged.flatMap(item => item.day.items || []), periodTotals = nutritionOf(allItems);
    const daily = Object.fromEntries(NUTRIENTS.map(key => [key, periodTotals[key] / divisor]));
    const avgCalories = daily.calories, avgProtein = daily.protein;
    const onTarget = logged.filter(item => Math.abs(item.totals.calories - state.goals.calories) <= state.goals.calories * .12).length;
    const stats = [["Average calories",formatNumber(avgCalories),"kcal per logged day"],["Average protein",`${formatNumber(avgProtein)}g`,"daily protein intake"],["Days on target",`${onTarget} / ${days.length}`,"within 12% of goal"],["Foods logged",allItems.length,`${logged.length} active days`]];
    $("#historyStats").innerHTML = stats.map(([label,value,note]) => `<div class="history-stat"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join("");
    const bounds = periodBounds(), start = new Date(`${bounds.start}T12:00:00`), end = new Date(`${bounds.end}T12:00:00`);
    $("#periodLabel").textContent = reportPeriod === "day" ? start.toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric"}) :
      reportPeriod === "year" ? String(start.getFullYear()) :
      reportPeriod === "quarter" ? `Q${Math.floor(start.getMonth()/3)+1} ${start.getFullYear()}` :
      `${start.toLocaleDateString("en-US",{month:"short",day:"numeric"})} – ${end.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}`;
    $("#chartKicker").textContent = `${reportPeriod} view · ${logged.length} logged day${logged.length === 1 ? "" : "s"}`;
    const points = groupReportPoints(days), max = Math.max(state.goals.calories * 1.15, ...points.map(point => point.value));
    $("#historyChart").innerHTML = points.map(point => `<div class="chart-column"><div class="chart-bar-wrap"><i class="chart-bar hover-info" data-tip="${formatNumber(point.value)} kcal" style="height:${point.value ? clamp(point.value/max*100,2,100):1}%"><span>${points.length <= 12 ? formatNumber(point.value) : ""}</span></i></div><label>${point.label}</label></div>`).join("");
    renderNutritionLabel(daily, divisor, logged.length);
    const tableDays = [...logged].reverse().slice(0, 31);
    $("#historyTable").innerHTML = `<div class="history-table-row header"><span>Date</span><span>Calories</span><span>Protein</span><span>Items</span><span>Water</span><span></span></div>${tableDays.map(item => {
      const date = new Date(`${item.date}T12:00:00`);
      return `<div class="history-table-row"><strong>${date.toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"})}</strong><span>${formatNumber(item.totals.calories)}</span><span>${formatNumber(item.totals.protein)}g</span><span>${item.day.items.length}</span><span>${item.day.water||0} glasses</span><button data-open-date="${item.date}" aria-label="Open this day"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></button></div>`;
    }).join("") || `<div class="no-results">No meals logged in this period.</div>`}`;
    $$("[data-open-date]").forEach(button => button.addEventListener("click", () => { selectedDate = button.dataset.openDate; switchView("today"); renderDate(); renderDashboard(); }));
    $$("#periodTabs button").forEach(button => button.classList.toggle("active", button.dataset.period === reportPeriod));
  }
  function pct(value, key) { return Math.round((value || 0) / DAILY_VALUES[key] * 100); }
  function renderNutritionLabel(n, divisor, loggedCount) {
    $("#nutritionLabel").innerHTML = FDA(n, { title: "Nutrition Facts", sizeLabel: reportPeriod === "day" ? "Selected day" : "Average / logged day", servingSize: `${loggedCount} day${loggedCount === 1 ? "" : "s"}`, estimated: true });
  }
  function nfRow(label,value,unit,percent,bold=false,indent=false) { return `<div class="nf-row ${indent?"indent":""}"><span>${bold?`<strong>${label}</strong>`:label} ${round(value,1)}${unit}</span>${percent===null?"":`<strong>${percent}%</strong>`}</div>`; }

  function renderDatabase(query = "") {
    const term = query.trim().toLowerCase(), foods = allFoods().filter(food => `${food.name} ${food.category} ${food.serving} ${food.source||""}`.toLowerCase().includes(term));
    $("#foodCount").textContent = foods.length;
    $("#foodTable").innerHTML = `<div class="database-row header"><span>Food</span><span>Category</span><span>Calories</span><span>Protein</span><span>Carbs</span><span>Fat</span><span>Fiber</span><span></span></div>${foods.map(food => `<div class="database-row" data-db-food="${food.id}">
      <div class="database-name"><strong>${escapeHtml(food.name)}</strong><span>${escapeHtml(food.serving)} · ${escapeHtml(food.source||"Personal")}</span></div><span>${escapeHtml(food.category)}</span>
      <span class="database-cell">${round(food.calories)}</span><span class="database-cell">${round(food.protein,1)}g</span><span class="database-cell">${round(food.carbs,1)}g</span><span class="database-cell">${round(food.fat,1)}g</span><span class="database-cell">${round(food.fiber,1)}g</span>
      <span class="database-actions"><button class="button button-secondary" data-db-edit="${food.id}">Edit</button><button class="button button-primary" data-db-add="${food.id}">+ Log</button></span></div>`).join("") || `<div class="no-results">No foods found.</div>`}`;
    $$("[data-db-add]").forEach(button => button.addEventListener("click", event => { event.stopPropagation(); selectedMeal = mealForCurrentTime(); selectFood(button.dataset.dbAdd); }));
    $$("[data-db-edit]").forEach(button => button.addEventListener("click", event => { event.stopPropagation(); openFoodEditor(button.dataset.dbEdit); }));
    $$("[data-db-food]").forEach(row => row.addEventListener("dblclick", () => openFoodEditor(row.dataset.dbFood)));
  }

  function openFoodEditor(foodId = "") {
    const form = $("#customFoodForm"); form.reset(); form.elements.id.value = foodId;
    if (foodId) {
      const food = findFood(foodId); if (!food) return;
      $("#customTitle").textContent = `Edit ${food.name}`; $("#saveCustomFood").textContent = "Save food changes";
      const category = form.elements.category;
      if (![...category.options].some(option => option.value === food.category)) category.add(new Option(food.category, food.category));
      [...form.elements].forEach(input => {
        if (input.name && food[input.name] !== undefined) input.value = input.type === "number" ? round(food[input.name], 1) : food[input.name];
      });
    } else { $("#customTitle").textContent = "Create custom food"; $("#saveCustomFood").textContent = "Save to database"; }
    openModal("#customModal");
  }
  function saveFood(event) {
    event.preventDefault(); const data = new FormData(event.target), id = data.get("id");
    const food = { id: id || `custom-${Date.now()}`, name:data.get("name").trim(), serving:data.get("serving").trim(), category:data.get("category"), source:id ? findFood(id)?.source : "Personal food", custom:true };
    NUTRIENTS.forEach(key => food[key] = Number(data.get(key) || 0));
    if (id) {
      const customIndex = state.customFoods.findIndex(item => item.id === id), importedIndex = state.importedFoods.findIndex(item => item.id === id);
      if (customIndex >= 0) state.customFoods[customIndex] = { ...state.customFoods[customIndex], ...food };
      else if (importedIndex >= 0) state.importedFoods[importedIndex] = { ...state.importedFoods[importedIndex], ...food };
      else {
        const { id: ignored, ...override } = food;
        state.foodOverrides[id] = override;
      }
      Object.values(state.entries).forEach(day => day.items?.forEach(item => { if (item.id === id) Object.assign(item, food, { id }); }));
    } else state.customFoods.push(food);
    saveState(); event.target.reset(); closeModal("#customModal"); renderDatabase($("#databaseSearch").value); renderDashboard(); toast(id ? "Food updated" : "Custom food saved", `${food.name} is ready to log.`);
  }

  async function searchGlobalFoods(event) {
    event.preventDefault(); const query = $("#globalFoodSearchInput").value.trim(); if (query.length < 2) return;
    $("#globalFoodResults").innerHTML = `<div class="no-results">Searching USDA FoodData Central…</div>`;
    try {
      const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=DEMO_KEY&pageSize=20&query=${encodeURIComponent(query)}`;
      const response = await fetch(url); if (!response.ok) throw new Error("Search unavailable");
      const data = await response.json(); const foods = (data.foods || []).map(mapUsdaFood).filter(food => food.name && food.calories);
      $("#globalFoodResults").innerHTML = foods.length ? foods.map(food => `<button class="result-row global-result-row" data-import-food="${food.id}">
        <span class="global-result-image">${food.image ? `<img src="${food.image}" alt="">` : ""}</span><span class="result-name"><strong>${escapeHtml(food.name)}</strong><span>${escapeHtml(food.brand || "USDA FoodData Central")} · ${escapeHtml(food.serving)}</span></span>
        <span class="result-macro">P ${round(food.protein,1)} · C ${round(food.carbs,1)} · F ${round(food.fat,1)}</span><span class="result-calories">${round(food.calories)}<span>kcal</span></span></button>`).join("") : `<div class="no-results">No usable nutrition records found for "${escapeHtml(query)}".</div>`;
      $$("[data-import-food]").forEach(button => button.addEventListener("click", () => { const food = foods.find(item => item.id === button.dataset.importFood); importGlobalFood(food); }));
    } catch { $("#globalFoodResults").innerHTML = `<div class="no-results">The global database is temporarily unavailable. Your built-in library still has ${allFoods().length} foods.</div>`; }
  }
  function mapUsdaFood(raw) {
    const lookup = {};
    (raw.foodNutrients || []).forEach(item => lookup[item.nutrientName?.toLowerCase()] = Number(item.value || 0));
    const get = (...names) => { for (const name of names) if (lookup[name.toLowerCase()] !== undefined) return lookup[name.toLowerCase()]; return 0; };
    return normalizeFood({
      id:`usda-${raw.fdcId}`, name:raw.description, brand:raw.brandOwner || raw.brandName || "", category:"Packaged", serving: raw.servingSize ? `${raw.servingSize}${raw.servingSizeUnit || "g"}` : "100g serving",
      calories:get("Energy","Energy (Atwater General Factors)","Energy (Atwater Specific Factors)"), protein:get("Protein"), carbs:get("Carbohydrate, by difference"), fat:get("Total lipid (fat)"), fiber:get("Fiber, total dietary"),
      saturatedFat:get("Fatty acids, total saturated"), transFat:get("Fatty acids, total trans"), cholesterol:get("Cholesterol"), sodium:get("Sodium, Na"), sugars:get("Sugars, Total","Total Sugars"), addedSugars:get("Sugars, added"),
      vitaminD:get("Vitamin D (D2 + D3), International Units","Vitamin D (D2 + D3)"), calcium:get("Calcium, Ca"), iron:get("Iron, Fe"), potassium:get("Potassium, K"), vitaminA:get("Vitamin A, RAE"), vitaminC:get("Vitamin C, total ascorbic acid"),
      source:"USDA FoodData Central", imported:true, estimated:false
    });
  }
  function importGlobalFood(food) {
    if (!state.importedFoods.some(item => item.id === food.id)) state.importedFoods.push(food);
    saveState(); closeModal("#globalFoodModal"); renderDatabase($("#databaseSearch").value); toast("Food imported", `${food.name} was added to your database.`);
  }

  function renderInsights() {
    const days = Array.from({length:30},(_,i)=>state.entries[addDays(todayIso(),-i)]||{items:[],water:0}), items=days.flatMap(day=>day.items||[]), totals=nutritionOf(items), logged=days.filter(day=>day.items?.length).length||1;
    const categoryCounts=items.reduce((a,item)=>(a[item.category]=(a[item.category]||0)+1,a),{}), top=Object.entries(categoryCounts).sort((a,b)=>b[1]-a[1])[0]?.[0]||"None yet";
    const cards=[["Consistency",`${calculateStreak()} days`,"Current logging streak","Every complete day sharpens your long-term view."],["Protein",`${Math.round((totals.protein/logged)/state.goals.protein*100)}%`,"Of average daily target","Your 30-day protein target performance."],["Fiber",`${Math.round((totals.fiber/logged)/state.goals.fiber*100)}%`,"Of average daily target","A useful signal for plant variety and digestion."],["Hydration",round(days.reduce((s,d)=>s+(d.water||0),0)/logged,1),"Average glasses per day",`Your target is ${state.goals.water} glasses.`],["Most logged",top,"Top food category","The category appearing most in the last 30 days."],["Database",allFoods().length,"Foods available",`${state.customFoods.length+state.importedFoods.length} personal or imported records.`]];
    $("#insightGrid").innerHTML=cards.map(([k,n,t,p])=>`<article class="insight-card"><p class="card-kicker">${k}</p><div class="insight-number">${n}</div><h3>${t}</h3><p>${p}</p></article>`).join("");
  }
  function renderSettings() {
    const form = $("#settingsForm");
    Object.entries(state.goals).forEach(([key,value]) => { if (form.elements[key]) form.elements[key].value = value; });
    Object.entries(state.profile).forEach(([key,value]) => { if (form.elements[key] && key !== "photo") form.elements[key].value = value ?? ""; });
    $("#weightUnitLabel").textContent = state.profile.weightUnit;
    $("#goalWeightUnitLabel").textContent = state.profile.weightUnit;
    renderProfilePhoto("#settingsProfilePhoto");
  }

  function saveSettings(event) {
    event.preventDefault();
    const data = new FormData(event.target);
    Object.keys(state.goals).forEach(key => state.goals[key] = Number(data.get(key)));
    const numeric = new Set(["currentWeight","goalWeight","height","exerciseGoal"]);
    ["displayName","email","birthday","favoriteFood","location","foodPhilosophy","bio","currentWeight","goalWeight","height","activityLevel","primaryGoal","exerciseGoal","sidebarMetric","weightUnit","weekStart","calendarDefault"].forEach(key => {
      state.profile[key] = numeric.has(key) ? Number(data.get(key) || 0) : data.get(key);
    });
    if (state.profile.currentWeight) {
      const latest = latestWeight();
      if (!latest || Math.abs(latest - state.profile.currentWeight) > .01) state.weights.push({ id:`weight-settings-${Date.now()}`, date:todayIso(), weight:state.profile.currentWeight, notes:"Updated in settings" });
    }
    calendarMode = state.profile.calendarDefault;
    saveState(); renderAll(); $("#settingsStatus").textContent = `Saved ${new Date().toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}`;
    toast("Settings saved","Your profile, goals, and workspace preferences are updated.");
  }

  function switchSettingsPane(name) {
    $$("[data-settings-tab]").forEach(button => button.classList.toggle("active", button.dataset.settingsTab === name));
    $$("[data-settings-pane]").forEach(pane => pane.classList.toggle("active", pane.dataset.settingsPane === name));
  }

  function switchView(view) {
    $$(".view").forEach(section=>section.classList.remove("active")); $(`#${view}View`)?.classList.add("active");
    $$(".nav-item").forEach(item=>item.classList.toggle("active",item.dataset.view===view));
    if(view==="calendar")renderCalendar(); if(view==="weekly"){weekAnchor=todayIso();renderWeekly();} if(view==="monthly"){monthAnchor=todayIso();renderMonthly();} if(view==="history")renderHistory(); if(view==="foods")renderDatabase($("#databaseSearch").value); if(view==="insights")renderInsights(); if(view==="health")renderHealth(); if(view==="settings")renderSettings();
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function openModal(selector) {
    $$(".modal-backdrop.open").forEach(modal=>closeModal(`#${modal.id}`)); const modal=$(selector); modal.classList.add("open"); modal.setAttribute("aria-hidden","false"); modal.style.cssText="opacity:1;visibility:visible;pointer-events:auto"; document.body.style.overflow="hidden";
  }
  function closeModal(selector) { if(selector==="#scanModal")stopScanCamera(); const modal=$(selector); modal.classList.remove("open"); modal.setAttribute("aria-hidden","true"); modal.style.cssText="opacity:0;visibility:hidden;pointer-events:none"; if(!$(".modal-backdrop.open"))document.body.style.overflow=""; }
  window.foodlogUI = { openModal, closeModal };
  function toast(title,message){const e=document.createElement("div");e.className="toast";e.innerHTML=`<strong>${escapeHtml(title)}</strong>${escapeHtml(message)}`;$("#toastRegion").appendChild(e);setTimeout(()=>e.remove(),3600);}
  function downloadBlob(content, type, filename) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function csvCell(value) { return `"${String(value ?? "").replaceAll('"','""')}"`; }
  function exportCsv() {
    const rows = [["Record Type","Date","Meal / Activity","Name","Amount","Calories","Protein g","Carbs g","Fat g","Fiber g","Weight","Planned","Notes"]];
    Object.entries(state.entries).sort(([a],[b]) => a.localeCompare(b)).forEach(([date,day]) => (day.items || []).forEach(item => {
      rows.push(["Food",date,item.meal,item.name,item.servings,item.calories*item.servings,item.protein*item.servings,item.carbs*item.servings,item.fat*item.servings,item.fiber*item.servings,"",item.planned?"Yes":"No",item.serving]);
    }));
    state.exercises.forEach(item => rows.push(["Exercise",item.date,item.type,item.type,item.minutes,item.calories,"","","","","","",item.notes]));
    state.weights.forEach(item => rows.push(["Weight",item.date,"","Weight","","","","","","",item.weight,"",item.notes]));
    downloadBlob(rows.map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8", `foodlog-export-${todayIso()}.csv`);
    toast("CSV exported","Food, exercise, and weight records were downloaded.");
  }

  function pdfEscape(value) { return String(value).replaceAll("\\","\\\\").replaceAll("(","\\(").replaceAll(")","\\)"); }
  function buildSimplePdf(lines) {
    const content = ["BT","/F1 19 Tf","52 760 Td",`(${pdfEscape(lines[0])}) Tj`,"/F1 10 Tf"];
    lines.slice(1).forEach((line,index) => content.push(`0 -${index === 0 ? 28 : 17} Td`, `(${pdfEscape(line)}) Tj`));
    content.push("ET");
    const stream = content.join("\n");
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    ];
    let pdf = "%PDF-1.4\n", offsets = [0];
    objects.forEach((object,index) => { offsets.push(pdf.length); pdf += `${index+1} 0 obj\n${object}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach(offset => pdf += `${String(offset).padStart(10,"0")} 00000 n \n`);
    pdf += `trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([new TextEncoder().encode(pdf)], { type:"application/pdf" });
  }

  function exportPdf() {
    const days = periodDays(), logged = days.filter(item => item.totals.calories), allItems = logged.flatMap(item => item.day.items || []), totals = nutritionOf(allItems), divisor = logged.length || 1;
    const exerciseMinutes = weekExercise().reduce((sum,item)=>sum+Number(item.minutes||0),0);
    const lines = [
      "FOODLOG NUTRITION SUMMARY",
      `Profile: ${state.profile.displayName || "My foodlog"}`,
      `Generated: ${new Date().toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric"})}`,
      `Report range: ${$("#periodLabel")?.textContent || "Current period"}`,
      "",
      `Average calories: ${formatNumber(totals.calories/divisor)} kcal`,
      `Average protein: ${round(totals.protein/divisor,1)} g`,
      `Average carbohydrates: ${round(totals.carbs/divisor,1)} g`,
      `Average fat: ${round(totals.fat/divisor,1)} g`,
      `Average fiber: ${round(totals.fiber/divisor,1)} g`,
      `Average sodium: ${formatNumber(totals.sodium/divisor)} mg`,
      `Current weight: ${round(latestWeight(),1)} ${state.profile.weightUnit}`,
      `Goal weight: ${round(state.profile.goalWeight,1)} ${state.profile.weightUnit}`,
      `Exercise this week: ${exerciseMinutes} minutes`,
      `Foods logged in period: ${allItems.length}`,
      "",
      "This report is for personal tracking and is not medical advice.",
      "Built-in micronutrient values may be estimates."
    ];
    downloadBlob(buildSimplePdf(lines), "application/pdf", `foodlog-summary-${todayIso()}.pdf`);
    toast("PDF exported","Your nutrition and health summary was downloaded.");
  }

  // ---- AI food scanner ----
  function getAuthToken() { try { return (JSON.parse(localStorage.getItem("foodlog_session")) || {}).token || ""; } catch { return ""; } }
  function setScanStage(name) { $("#scanStage").className = `scan-stage state-${name}`; }
  function renderScanMealSelector() {
    $("#scanMealSelector").innerHTML = MEALS.map(meal => `<button class="meal-choice ${meal === selectedMeal ? "active" : ""}" data-scan-meal="${meal}" type="button">${meal}</button>`).join("");
    $$("[data-scan-meal]").forEach(button => button.addEventListener("click", () => { selectedMeal = button.dataset.scanMeal; renderScanMealSelector(); }));
  }
  async function openScanModal(meal = mealForCurrentTime()) {
    scanCapturedAt = null; selectedMeal = meal; scanImage = ""; scanItems = [];
    $("#scanResults").hidden = true; $("#scanResults").innerHTML = "";
    $("#scanResultControls").hidden = true; $("#scanControls").hidden = false;
    $("#scanHint").hidden = false; $("#scanMealSelector").hidden = false;
    $("#scanPreview").removeAttribute("src");
    renderScanMealSelector(); openModal("#scanModal");
    await startScanCamera();
  }
  async function startScanCamera() {
    setScanStage("camera"); $("#scanCapture").disabled = false;
    if (!navigator.mediaDevices?.getUserMedia) return setScanStage("fallback");
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      const video = $("#scanVideo"); video.srcObject = scanStream; await video.play().catch(() => {});
    } catch { setScanStage("fallback"); }
  }
  function stopScanCamera() {
    if (scanStream) { scanStream.getTracks().forEach(track => track.stop()); scanStream = null; }
    const video = $("#scanVideo"); if (video) video.srcObject = null;
  }
  async function captureScan() {
    const video = $("#scanVideo");
    if (!scanStream || !video.videoWidth) return $("#scanUpload").click();
    const max = 1000, scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/jpeg", .8);
    stopScanCamera(); await runScan(image);
  }
  async function handleScanUpload(input) {
    if (!input.files?.[0]) return;
    let image; try { image = await compressImage(input.files[0]); } catch { input.value = ""; return toast("Photo could not be read", "Try another JPG or PNG."); }
    input.value = ""; stopScanCamera(); await runScan(image);
  }
  async function runScan(image) {
    scanImage = image; $("#scanPreview").src = image;
    $("#scanHint").hidden = true; $("#scanControls").hidden = true; $("#scanMealSelector").hidden = true;
    setScanStage("loading");
    try {
      const response = await fetch("/api/scan", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${getAuthToken()}` }, body: JSON.stringify({ image }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The scanner is busy. Please try again.");
      if (!data.items?.length) { toast("No food detected", data.summary || "Try a clearer photo of the whole plate."); return retakeScan(); }
      scanItems = data.items; scanSummary = data.summary || "";
      scanItems.forEach(item => { item._qty = 1; item._on = true; });
      renderScanResults(scanItems, scanSummary);
    } catch (error) { toast("Scan failed", error.message || "Please try again."); retakeScan(); }
  }
  function retakeScan() { openScanModal(selectedMeal); }
  const qtyLabel = q => { q = Number(q || 1); return (Number.isInteger(q) ? String(q) : String(round(q, 2))) + "×"; };
  const stepQty = (q, dir) => clamp(round(Number(q || 1) + dir * 0.5, 2), 0.5, 20);
  function resultStepper(kind, index, qty) {
    return `<span class="qty-stepper" title="Adjust portion size">
      <button type="button" class="qty-btn" data-${kind}-step="${index}" data-dir="-1" aria-label="Smaller portion"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
      <span class="qty-val" data-${kind}-qtylabel="${index}">${qtyLabel(qty)}</span>
      <button type="button" class="qty-btn" data-${kind}-step="${index}" data-dir="1" aria-label="Bigger portion"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
    </span>`;
  }
  function renderScanResults(items, summary) {
    setScanStage("results");
    $("#scanMealSelector").hidden = false; renderScanMealSelector();
    $("#scanResults").hidden = false; $("#scanResultControls").hidden = false;
    $("#scanControls").hidden = true; $("#scanHint").hidden = true;
    const cls = c => c >= .75 ? "high" : c >= .5 ? "med" : "low";
    const label = c => c >= .75 ? "Sure" : c >= .5 ? "Likely" : "Guess";
    const total = items.reduce((sum, it) => { const q = Number(it._qty || 1); const n = normalizeFood({ ...it, category: mapScanCategory(it.category) }); NUTRIENTS.forEach(k => sum[k] += Number(n[k] || 0) * q); return sum; }, emptyTotals());
    $("#scanResults").innerHTML = (summary ? `<div class="scan-summary">${escapeHtml(summary)}</div>` : "") + items.map((item, index) => { const q = Number(item._qty || 1); return `
      <label class="scan-result">
        <input type="checkbox" data-scan-i="${index}" ${item._on === false ? "" : "checked"}>
        <span class="scan-result-name"><strong>${escapeHtml(item.name)}<span class="conf ${cls(item.confidence)}">${label(item.confidence)}</span></strong><span>${qtyLabel(q)} ${escapeHtml(item.serving)} · P ${round(item.protein * q, 1)} · C ${round(item.carbs * q, 1)} · F ${round(item.fat * q, 1)}${item.note ? ` · ${escapeHtml(item.note)}` : ""}</span></span>
        ${resultStepper("scan", index, q)}
        <span class="scan-result-cal">${round(item.calories * q)}<span>kcal</span></span>
      </label>`; }).join("") + (items.length ? `<div class="result-nf">${FDA(total, { title: "Nutrition Facts", sizeLabel: "Detected meal", servingSize: `${items.length} item${items.length === 1 ? "" : "s"} · portions adjusted`, variant: "compact", estimated: true })}</div>` : "");
    $$("[data-scan-i]", $("#scanResults")).forEach(box => box.addEventListener("change", () => { const it = scanItems[Number(box.dataset.scanI)]; if (it) it._on = box.checked; }));
    $$("[data-scan-step]", $("#scanResults")).forEach(btn => btn.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      const i = Number(btn.dataset.scanStep); if (!scanItems[i]) return;
      scanItems[i]._qty = stepQty(scanItems[i]._qty, Number(btn.dataset.dir));
      renderScanResults(scanItems, scanSummary);
    }));
  }
  function mapScanCategory(category) {
    const known = ["Fruit", "Vegetables", "Protein", "Dairy", "Grains", "Legumes", "Nuts", "Drink", "Meal", "Breakfast", "Snack", "Fats"];
    if (known.includes(category)) return category;
    const c = String(category || "").toLowerCase();
    if (/fruit/.test(c)) return "Fruit";
    if (/veg|salad|green/.test(c)) return "Vegetables";
    if (/meat|protein|fish|poultry|egg|main/.test(c)) return "Protein";
    if (/dairy|milk|cheese|yog/.test(c)) return "Dairy";
    if (/grain|rice|bread|staple|starch|cereal|ugali|pap|fufu/.test(c)) return "Grains";
    if (/legume|bean|lentil|pulse/.test(c)) return "Legumes";
    if (/nut|seed/.test(c)) return "Nuts";
    if (/drink|beverage|juice|tea|coffee|water/.test(c)) return "Drink";
    if (/snack|dessert|sweet|fried/.test(c)) return "Snack";
    if (/oil|fat|butter/.test(c)) return "Fats";
    return "Meal";
  }
  function addScannedFoods() {
    const checked = $$("[data-scan-i]").filter(box => box.checked).map(box => scanItems[Number(box.dataset.scanI)]).filter(Boolean);
    if (!checked.length) return toast("Nothing selected", "Tick at least one item to add.");
    const meal = selectedMeal, planned = selectedDate > todayIso(), wasLogged = hasMealLog(selectedDate);
    checked.forEach(item => {
      const food = normalizeFood({ id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: item.name, serving: item.serving, category: mapScanCategory(item.category), calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat, fiber: item.fiber, source: "AI photo scan", scanned: true });
      getDay().items.push({ ...food, entryId: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, meal, servings: Number(item._qty || 1), photo: scanImage, ...(scanCapturedAt ? {loggedAt:scanCapturedAt} : {}), planned });
    });
    saveState(); stopScanCamera(); closeModal("#scanModal"); renderDashboard(); finishFoodLog(wasLogged, meal);
    toast(planned ? "Meals planned" : "Foods logged", `${checked.length} scanned item${checked.length === 1 ? "" : "s"} added to ${meal.toLowerCase()}.`);
  }

  // ---- Natural-language meal describe ----
  let describeItems = [];
  let describeSummary = "";
  function renderDescribeMealSelector() {
    $("#describeMealSelector").innerHTML = MEALS.map(meal => `<button class="meal-choice ${meal === selectedMeal ? "active" : ""}" data-describe-meal="${meal}" type="button">${meal}</button>`).join("");
    $$("[data-describe-meal]").forEach(button => button.addEventListener("click", () => { selectedMeal = button.dataset.describeMeal; renderDescribeMealSelector(); }));
  }
  function openDescribeModal(meal = mealForCurrentTime()) {
    selectedMeal = meal; describeItems = [];
    $("#describeInput").value = "";
    $("#describeResults").hidden = true; $("#describeResults").innerHTML = "";
    $("#describeResultControls").hidden = true; $("#describeControls").hidden = false;
    $("#describeLoading").hidden = true; $("#describeExamples").hidden = false;
    renderDescribeMealSelector(); openModal("#describeModal");
    setTimeout(() => $("#describeInput").focus(), 60);
  }
  async function runDescribe() {
    const text = $("#describeInput").value.trim();
    if (!text) { $("#describeInput").focus(); return toast("Nothing to analyze", "Type what you ate first."); }
    $("#describeControls").hidden = true; $("#describeExamples").hidden = true; $("#describeResults").hidden = true;
    $("#describeLoading").hidden = false;
    try {
      const response = await fetch("/api/parse", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${getAuthToken()}` }, body: JSON.stringify({ text }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The parser is busy. Please try again.");
      if (!data.items?.length) { $("#describeLoading").hidden = true; $("#describeControls").hidden = false; $("#describeExamples").hidden = false; return toast("No foods found", data.summary || "Try describing it a little differently."); }
      describeItems = data.items; describeSummary = data.summary || "";
      describeItems.forEach(item => { item._qty = 1; item._on = true; });
      renderDescribeResults(describeItems, describeSummary);
    } catch (error) {
      $("#describeLoading").hidden = true; $("#describeControls").hidden = false; $("#describeExamples").hidden = false;
      toast("Couldn't read that", error.message || "Please try again.");
    }
  }
  function renderDescribeResults(items, summary) {
    $("#describeLoading").hidden = true;
    $("#describeResults").hidden = false; $("#describeResultControls").hidden = false;
    $("#describeControls").hidden = true;
    $("#describeMealSelector").hidden = false; renderDescribeMealSelector();
    const totals = items.reduce((sum, item) => { const q = Number(item._qty || 1); sum.calories += item.calories * q; sum.protein += item.protein * q; sum.carbs += item.carbs * q; sum.fat += item.fat * q; sum.fiber += item.fiber * q; return sum; }, { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
    $("#describeResults").innerHTML = (summary ? `<div class="scan-summary">${escapeHtml(summary)}</div>` : "") + items.map((item, index) => { const q = Number(item._qty || 1); return `
      <label class="describe-result">
        <input type="checkbox" data-describe-i="${index}" ${item._on === false ? "" : "checked"}>
        <span class="describe-emoji" aria-hidden="true">${escapeHtml(item.emoji || "🍽️")}</span>
        <span class="describe-result-name"><strong>${escapeHtml(item.name)}</strong><span>${qtyLabel(q)} ${escapeHtml(item.serving)} · P ${round(item.protein * q, 1)} · C ${round(item.carbs * q, 1)} · F ${round(item.fat * q, 1)}${item.note ? ` · ${escapeHtml(item.note)}` : ""}</span></span>
        ${resultStepper("describe", index, q)}
        <span class="describe-result-cal">${round(item.calories * q)}<span>kcal</span></span>
      </label>`; }).join("") + `
      <div class="describe-total">
        <span>Total</span>
        <span class="describe-total-macros">P ${round(totals.protein, 1)}g · C ${round(totals.carbs, 1)}g · F ${round(totals.fat, 1)}g · Fiber ${round(totals.fiber, 1)}g</span>
        <strong>${formatNumber(totals.calories)}<span>kcal</span></strong>
      </div>` + (items.length ? `<div class="result-nf">${FDA(items.reduce((sum, it) => { const q = Number(it._qty || 1); const n = normalizeFood({ ...it, category: mapScanCategory(it.category) }); NUTRIENTS.forEach(k => sum[k] += Number(n[k] || 0) * q); return sum; }, emptyTotals()), { title: "Nutrition Facts", sizeLabel: "Described meal", servingSize: `${items.length} item${items.length === 1 ? "" : "s"} · portions adjusted`, variant: "compact", estimated: true })}</div>` : "");
    $$("[data-describe-i]", $("#describeResults")).forEach(box => box.addEventListener("change", () => { const it = describeItems[Number(box.dataset.describeI)]; if (it) it._on = box.checked; }));
    $$("[data-describe-step]", $("#describeResults")).forEach(btn => btn.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      const i = Number(btn.dataset.describeStep); if (!describeItems[i]) return;
      describeItems[i]._qty = stepQty(describeItems[i]._qty, Number(btn.dataset.dir));
      renderDescribeResults(describeItems, describeSummary);
    }));
  }
  function addDescribedFoods() {
    const checked = $$("[data-describe-i]").filter(box => box.checked).map(box => describeItems[Number(box.dataset.describeI)]).filter(Boolean);
    if (!checked.length) return toast("Nothing selected", "Tick at least one item to add.");
    const meal = selectedMeal, planned = selectedDate > todayIso(), wasLogged = hasMealLog(selectedDate);
    checked.forEach(item => {
      const food = normalizeFood({ id: `nl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: item.name, serving: item.serving, category: mapScanCategory(item.category), calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat, fiber: item.fiber, emoji: item.emoji, source: "Natural language", scanned: true });
      getDay().items.push({ ...food, entryId: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, meal, servings: Number(item._qty || 1), planned });
    });
    saveState(); closeModal("#describeModal"); renderDashboard(); finishFoodLog(wasLogged, meal);
    toast(planned ? "Meals planned" : "Foods logged", `${checked.length} item${checked.length === 1 ? "" : "s"} added to ${meal.toLowerCase()}.`);
  }

  function bindEvents() {
    $$("[data-enter-app]").forEach(button=>button.addEventListener("click",showApp)); $("#showLanding").addEventListener("click",showLanding);
    $$(".nav-item,[data-view]").forEach(button=>button.addEventListener("click",()=>button.dataset.view&&switchView(button.dataset.view)));
    $("#prevDay").addEventListener("click",()=>{selectedDate=addDays(selectedDate,-1);renderDate();renderDashboard();});
    $("#nextDay").addEventListener("click",()=>{selectedDate=addDays(selectedDate,1);renderDate();renderDashboard();});
    $("#todayButton").addEventListener("click",()=>{selectedDate=todayIso();renderDate();renderDashboard();});
    $("#backToToday").addEventListener("click",()=>{selectedDate=todayIso();renderDate();renderDashboard();});
    $("#dateButton").addEventListener("click",event=>{event.stopPropagation();toggleDatePop();});
    $("#datePopPrev")?.addEventListener("click",()=>shiftDatePop(-1));
    $("#datePopNext")?.addEventListener("click",()=>shiftDatePop(1));
    $("#datePopToday")?.addEventListener("click",()=>{selectedDate=todayIso();datePopAnchor=todayIso();renderDate();renderDashboard();closeDatePop();});
    document.addEventListener("keydown",event=>{if(event.key==="Escape")closeDatePop();});
    $("#datePicker").addEventListener("change",event=>{if(event.target.value){selectedDate=event.target.value;renderDate();renderDashboard();}});
    $("#addFoodTop").addEventListener("click",()=>openFoodModal(mealForCurrentTime())); $("#globalSearch").addEventListener("click",()=>openFoodModal(mealForCurrentTime()));
    $("#foodyLog").addEventListener("click", openFoodyLog);
    $("#foodyNudgeLog").addEventListener("click", openFoodyLog);
    $("#foodyReminders").addEventListener("click", () => setFoodyReminders(!foodyRemindersOn()));
    $("#foodyMute").addEventListener("click", () => setFoodyReminders(false));
    $("#foodySnooze").addEventListener("click", () => {
      $("#foodyNudge").hidden = true;
      foodyNudgeAt = Date.now() + 30 * 60_000;
    });
    window.setInterval(checkFoodyReminder, 20_000);
    $("#scanFoodTop")?.addEventListener("click",()=>openScanModal(mealForCurrentTime()));
    $("#scanCapture")?.addEventListener("click",captureScan); $("#scanUpload")?.addEventListener("change",event=>handleScanUpload(event.target));
    $("#scanRetake")?.addEventListener("click",retakeScan); $("#scanAddSelected")?.addEventListener("click",addScannedFoods);
    $("#describeFoodTop")?.addEventListener("click",()=>openDescribeModal(mealForCurrentTime()));
    $("#describeAnalyze")?.addEventListener("click",runDescribe); $("#describeAddSelected")?.addEventListener("click",addDescribedFoods);
    $("#describeRedo")?.addEventListener("click",()=>{$("#describeResults").hidden=true;$("#describeResultControls").hidden=true;$("#describeControls").hidden=false;$("#describeExamples").hidden=false;$("#describeInput").focus();});
    $$("[data-describe-example]").forEach(button=>button.addEventListener("click",()=>{$("#describeInput").value=button.dataset.describeExample;$("#describeInput").focus();}));
    $("#copyYesterday").addEventListener("click",copyYesterday); $("#foodSearchInput").addEventListener("input",event=>renderFoodResults(event.target.value));
    $$("[data-food-tab]").forEach(button=>button.addEventListener("click",()=>{foodTab=button.dataset.foodTab;renderFoodTabs();renderFoodResults($("#foodSearchInput").value);}));
    $("#addPhotoImport")?.addEventListener("click",e=>{e.currentTarget.href="/photo-import.html?day="+encodeURIComponent(selectedDate);});
    $("#addActionPhoto")?.addEventListener("click",()=>openScanModal(selectedMeal));
    $("#addActionDescribe")?.addEventListener("click",()=>openDescribeModal(selectedMeal));
    $("#addActionCreate")?.addEventListener("click",()=>openFoodEditor());
    $("#inlineDescribeAnalyze")?.addEventListener("click", () => {
      const text = ($("#inlineDescribeInput")?.value || "").trim();
      if (!text) { $("#inlineDescribeInput")?.focus(); return toast("Nothing to analyze", "Type what you ate first."); }
      closeModal("#foodModal");
      openDescribeModal(selectedMeal);
      $("#describeInput").value = text;
      runDescribe();
    });
    $("#inlineDescribeInput")?.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        $("#inlineDescribeAnalyze")?.click();
      }
    });
    $("#servingAmount").addEventListener("input",renderNutritionPreview); $("#portionForm").addEventListener("submit",addSelectedFood);
    $$("[data-serving-step]").forEach(button=>button.addEventListener("click",()=>stepServing(button.dataset.servingStep,Number(button.dataset.dir))));
    $("#portionPhotoInput").addEventListener("change",event=>handlePhoto(event.target,"portion")); $("#portionCameraInput").addEventListener("change",event=>handlePhoto(event.target,"portion"));
    $("#removePortionPhoto").addEventListener("click",()=>{pendingPhoto="";updatePhotoPreview("#portionPhotoPreview","");});
    $("#entryForm").addEventListener("submit",saveEntry); $("#entryServings").addEventListener("input",renderEntryLabel); $("#entryPhotoInput").addEventListener("change",event=>handlePhoto(event.target,"entry")); $("#entryCameraInput").addEventListener("change",event=>handlePhoto(event.target,"entry"));
    $("#removeEntryPhoto").addEventListener("click",()=>{editingEntryPhoto="";updatePhotoPreview("#entryPhotoPreview","","No meal photo");});
    $("#deleteEntryButton").addEventListener("click",()=>deleteEntry($("#entryId").value,true));
    $("#customFoodLink").addEventListener("click",()=>openFoodEditor()); $("#createFoodButton").addEventListener("click",()=>openFoodEditor()); $("#customFoodForm").addEventListener("submit",saveFood);
    $("#databaseSearch").addEventListener("input",event=>renderDatabase(event.target.value)); $("#globalDatabaseButton").addEventListener("click",()=>openModal("#globalFoodModal")); $("#globalSearchForm").addEventListener("submit",searchGlobalFoods);
    $$("#calendarModeTabs button").forEach(button=>button.addEventListener("click",()=>{calendarMode=button.dataset.calendarMode;renderCalendar();}));
    $("#calendarPrev").addEventListener("click",()=>shiftCalendar(-1)); $("#calendarNext").addEventListener("click",()=>shiftCalendar(1));
    $("#weekPrev")?.addEventListener("click",()=>{weekAnchor=addDays(weekAnchor,-7);renderWeekly();}); $("#weekNext")?.addEventListener("click",()=>{weekAnchor=addDays(weekAnchor,7);renderWeekly();}); $("#weekToday")?.addEventListener("click",()=>{weekAnchor=todayIso();renderWeekly();});
    $("#monthPrev")?.addEventListener("click",()=>{monthAnchor=shiftMonthIso(monthAnchor,-1);renderMonthly();}); $("#monthNext")?.addEventListener("click",()=>{monthAnchor=shiftMonthIso(monthAnchor,1);renderMonthly();}); $("#monthToday")?.addEventListener("click",()=>{monthAnchor=todayIso();renderMonthly();});
    $("#planMealButton").addEventListener("click",()=>{selectedDate=calendarAnchor < todayIso() ? todayIso() : calendarAnchor;switchView("today");renderDate();renderDashboard();openFoodModal(mealForCurrentTime());});
    $$("#periodTabs button").forEach(button=>button.addEventListener("click",()=>{reportPeriod=button.dataset.period;reportAnchor=todayIso();renderHistory();}));
    $("#periodPrev").addEventListener("click",()=>shiftPeriod(-1)); $("#periodNext").addEventListener("click",()=>shiftPeriod(1));
    $("#settingsForm").addEventListener("submit",saveSettings);
    $$("[data-settings-tab]").forEach(button=>button.addEventListener("click",()=>switchSettingsPane(button.dataset.settingsTab)));
    $("#exportCsv").addEventListener("click",exportCsv); $("#exportPdf").addEventListener("click",exportPdf);
    $("#settingsExportCsv").addEventListener("click",exportCsv); $("#settingsExportPdf").addEventListener("click",exportPdf);
    $("#profileButton").addEventListener("click",openProfile);
    $("#topUserBtn")?.addEventListener("click",event=>{event.stopPropagation();toggleHeaderMenu();});
    $$(".tum-link").forEach(button=>button.addEventListener("click",()=>{switchView(button.dataset.view);toggleHeaderMenu(false);}));
    $("#tumSignOut")?.addEventListener("click",signOutApp);
    document.addEventListener("click",event=>{if(!$("#topUserMenu")?.hidden&&!event.target.closest(".top-user"))toggleHeaderMenu(false);});
    document.addEventListener("keydown",event=>{if(event.key==="Escape")toggleHeaderMenu(false);});
    $("#dayNotes")?.addEventListener("input",onDayNotesInput);
    $("#dayNotes")?.addEventListener("blur",()=>{clearTimeout(notesTimer);getDay().notes=$("#dayNotes").value;saveState();const s=$("#dayNotesStatus");if(s)s.textContent=$("#dayNotes").value.trim()?"Saved":"";});
    initTodaySort();
    $("#editProfileButton").addEventListener("click",()=>{closeModal("#profileModal");switchView("settings");switchSettingsPane("profile");});
    $("#profilePhotoInput").addEventListener("change",async event=>{if(event.target.files?.[0]){state.profile.photo=await compressImage(event.target.files[0]);saveState();renderSettings();renderProfileSummary();event.target.value="";}});
    $("#removeProfilePhoto").addEventListener("click",()=>{state.profile.photo="";saveState();renderSettings();renderProfileSummary();});
    $("#logExerciseButton").addEventListener("click",()=>{const form=$("#exerciseForm");form.elements.date.value=todayIso();openModal("#exerciseModal");});
    $("#logWeightButton").addEventListener("click",()=>{const form=$("#weightForm");form.elements.date.value=todayIso();form.elements.weight.value=latestWeight();$("#modalWeightUnit").textContent=state.profile.weightUnit;openModal("#weightModal");});
    $("#exerciseForm").addEventListener("submit",logExercise); $("#weightForm").addEventListener("submit",logWeight);
    $("#addWater").addEventListener("click",()=>{const day=getDay(), previous=day.water;day.water=clamp((day.water||0)+1,0,state.goals.water);saveState();renderWater(day.water>previous);});
    $("#resetData").addEventListener("click",()=>{state=seedData();saveState();selectedDate=todayIso();renderAll();toast("Demo restored","Foodlog has been reset to the sample history.");});
    $$(".modal-close").forEach(button=>button.addEventListener("click",()=>closeModal(`#${button.closest(".modal-backdrop").id}`)));
    $$(".modal-backdrop").forEach(backdrop=>backdrop.addEventListener("click",event=>{if(event.target===backdrop)closeModal(`#${backdrop.id}`);}));
    document.addEventListener("keydown",event=>{if(event.key==="Escape")$$(".modal-backdrop.open").forEach(modal=>closeModal(`#${modal.id}`));if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"){event.preventDefault();openFoodModal(mealForCurrentTime());}if(!event.ctrlKey&&!event.metaKey&&!["INPUT","SELECT","TEXTAREA"].includes(document.activeElement.tagName)){if(event.key.toLowerCase()==="t")switchView("today");if(event.key.toLowerCase()==="c")switchView("calendar");if(event.key.toLowerCase()==="w")switchView("weekly");if(event.key.toLowerCase()==="m")switchView("monthly");if(event.key.toLowerCase()==="h")switchView("history");if(event.key.toLowerCase()==="f")switchView("foods");}});
  }
  function renderAll(){renderDate();renderDashboard();renderSettings();renderCalendar();renderHistory();renderDatabase();renderInsights();renderHealth();renderProfileSummary();}

  // Pull the latest account state from the server before first paint so meals
  // logged on the phone show up on the website (and vice-versa). Debounced
  // local saves still push via _foodlogSyncState; the API merges entries.
  let knownRevision;
  let reading = false;
  let restored=false;
  async function pullServerState(checkOnly=false) {
    if(!restored || reading || window._foodlogSyncPending || window.FoodLogSync.isBlocked())return false;
    const localRevision=editRevision;
    reading=true;
    try {
      const session = getSession();
      if (!session?.token) return false;
      const options={cache:"no-store",headers:{Authorization:"Bearer "+session.token}};
      if(checkOnly){
        const stamp=await fetch("/api/sync/revision",options);
        if(stamp.status===401)window.FoodLogSync.rejected(session.token);
        if(!stamp.ok || (await stamp.json()).revision===knownRevision)return false;
      }
      const res = await fetch("/api/sync", options);
      if(res.status===401)window.FoodLogSync.rejected(session.token);
      if(!res.ok)throw Error('Could not fetch account diary');
      const data = await res.json();
      if(localRevision!==editRevision || window._foodlogSyncPending || getSession()?.token!==session.token)return false;
      if (!data?.state) {
        if(session.user?.id && localStorage.getItem(STORAGE_KEY) && Object.values(state.entries).some(day=>day.items?.length))window.FoodLogSync.queue(state);
        return false;
      }
      state = migrateState(data.state);
      knownRevision=data.revision;
      window.FoodLogSync.cache(state);
      window.FoodLogSync.banner('');
      return true;
    } catch {
      if(!window.FoodLogSync.isBlocked())window.FoodLogSync.banner('Could not refresh your diary. Reconnecting…');
      return false;
    } finally {reading=false;}
  }

  setInterval(()=>{
    if(document.visibilityState==="visible" && !document.activeElement?.matches("input,textarea,select,[contenteditable=true]"))pullServerState(true).then(changed=>{if(changed)renderAll();});
  },15000);
  for(const event of ['online','focus','foodlog-uploaded']){
    window.addEventListener(event,()=>pullServerState().then(changed=>{if(changed)renderAll();}));
  }
  bindEvents();
  (async () => {
    const atStart=editRevision;
    const cached=await window.FoodLogSync.restore();
    if(cached && atStart===editRevision)state=migrateState(cached);
    if(cached)renderAll();
    restored=true;
    await pullServerState();
    renderAll();
    greetFoody();
    const readingId=new URLSearchParams(location.search).get("reading");
    if (readingId && isAppPath() && getAuthToken()) {
      try {
        const response=await fetch("/api/meal-photos/"+encodeURIComponent(readingId),{headers:{Authorization:"Bearer "+getAuthToken()}});
        if(!response.ok)throw new Error("This reading could not be opened.");
        const photo=await response.json();
        if(!photo.result?.items?.length)throw new Error("Scan the photo to get a reading first.");
        selectedDate=photo.day; selectedMeal=MEALS.includes(photo.mealTag)?photo.mealTag:"Snacks";
        scanImage=photo.image; scanCapturedAt=photo.takenLocal?photo.takenLocal+(photo.utcOffset||""):null;
        scanItems=photo.result.items.map(item=>({...item,_qty:1,_on:true}));scanSummary=photo.result.summary||"";
        renderDate();renderDashboard();openModal("#scanModal");
        $("#scanPreview").src=scanImage;renderScanResults(scanItems,scanSummary);
        history.replaceState(null,"","/app");
      }catch(e){toast("Meal photo",e.message);}
    }
    // Refresh when the tab becomes visible again (e.g. after logging on phone).
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        pullServerState().then((ok) => { if (ok) renderAll(); });
      }
    });
  })();
  const lpYear=$("#lpYear"); if(lpYear)lpYear.textContent=new Date().getFullYear();
  const isAppPath = () => location.pathname === "/app" || location.pathname === "/app/" || location.hash === "#app";
  if(isAppPath())showApp(false); else showLanding(undefined,false);
  window.addEventListener("popstate", () => { if(isAppPath())showApp(false); else showLanding(undefined,false); });
})();
