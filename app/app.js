(function () {
  "use strict";

  const REGION = "CA";
  const elements = {
    backendUrl: document.getElementById("backend-url"),
    connect: document.getElementById("connect-button"),
    providers: document.getElementById("provider-list"),
    serviceStatus: document.getElementById("service-status"),
    suggestions: document.getElementById("suggestions"),
    addSuggestion: document.getElementById("add-suggestion"),
    recommend: document.getElementById("recommend-button"),
    recommendationStatus: document.getElementById("recommendation-status"),
    resultsSection: document.getElementById("results-section"),
    results: document.getElementById("results"),
    modelBadge: document.getElementById("model-badge"),
    llmNote: document.getElementById("llm-note"),
    suggestionTemplate: document.getElementById("suggestion-template"),
    suggestionPills: document.querySelectorAll(".suggestion-pill"),
  };

  const storedBackend = localStorage.getItem("ww-backend-url");
  const inferredBackend = location.protocol === "http:" || location.protocol === "https:" ? location.origin : "";
  elements.backendUrl.value = storedBackend || inferredBackend;
  let providers = [];

  function setStatus(element, message, isError) {
    element.textContent = message;
    element.classList.toggle("error", Boolean(isError));
  }

  function backendBase() {
    const value = elements.backendUrl.value.trim().replace(/\/+$/, "");
    if (!value) throw new Error("Enter the backend address first.");
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
      return url.toString().replace(/\/+$/, "");
    } catch {
      throw new Error("Enter a valid backend URL, such as http://192.168.1.20:3000.");
    }
  }

  async function api(path, options) {
    const response = await fetch(`${backendBase()}${path}`, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }

  function getFocusableControls() {
    return Array.from(document.querySelectorAll(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getClientRects().length > 0 && element.getAttribute("aria-hidden") !== "true");
  }

  function moveFocusWithArrows(event) {
    const directions = {
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
    };
    const direction = directions[event.key];
    if (!direction) return;

    const current = document.activeElement;
    if (current.matches("input:not([type=checkbox]), textarea, select")) return;

    const controls = getFocusableControls();
    if (!controls.length) return;
    if (!controls.includes(current)) {
      event.preventDefault();
      controls[0].focus();
      return;
    }

    const currentRect = current.getBoundingClientRect();
    const currentCenter = {
      x: currentRect.left + currentRect.width / 2,
      y: currentRect.top + currentRect.height / 2,
    };
    let nearest = null;
    let nearestScore = Infinity;

    controls.forEach((control) => {
      if (control === current) return;
      const rect = control.getBoundingClientRect();
      const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const dx = center.x - currentCenter.x;
      const dy = center.y - currentCenter.y;
      const forward = dx * direction.x + dy * direction.y;
      if (forward <= 0) return;
      const perpendicular = Math.abs(dx * direction.y - dy * direction.x);
      const score = forward + perpendicular * 2;
      if (score < nearestScore) {
        nearest = control;
        nearestScore = score;
      }
    });

    if (nearest) {
      event.preventDefault();
      nearest.focus();
      nearest.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function selectedProviderIds() {
    return Array.from(elements.providers.querySelectorAll("input[type=checkbox]:checked"))
      .map((checkbox) => Number(checkbox.value));
  }

  function renderProviders() {
    elements.providers.replaceChildren();
    if (!providers.length) {
      const empty = document.createElement("p");
      empty.className = "helper";
      empty.textContent = "Netflix, Amazon Prime Video, Crave, and Pluto TV aren't listed for this country.";
      elements.providers.append(empty);
      return;
    }
    const saved = new Set(JSON.parse(localStorage.getItem(`ww-provider-ids-${REGION}`) || "[]").map(Number));
    providers.forEach((provider) => {
      const label = document.createElement("label");
      label.className = "provider-option";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = String(provider.provider_id);
      checkbox.checked = saved.has(provider.provider_id);
      checkbox.addEventListener("change", saveSettings);
      const name = document.createElement("span");
      name.textContent = provider.provider_name;
      label.append(checkbox, name);
      elements.providers.append(label);
    });
    const anySelected = selectedProviderIds().length > 0;
    if (!anySelected) setStatus(elements.serviceStatus, "Select the services you use.", false);
  }

  function saveBackendAndRegion() {
    try {
      localStorage.setItem("ww-backend-url", backendBase());
    } catch {
      localStorage.setItem("ww-backend-url", elements.backendUrl.value.trim());
    }
  }

  function saveSettings() {
    saveBackendAndRegion();
    localStorage.setItem(`ww-provider-ids-${REGION}`, JSON.stringify(selectedProviderIds()));
  }

  async function loadProviders() {
    setStatus(elements.serviceStatus, "Connecting and loading services...", false);
    elements.providers.replaceChildren();
    try {
      saveBackendAndRegion();
      const config = await api("/api/config");
      elements.llmNote.textContent = config.llmConfigured
        ? "Personalized group picks use the configured Gemini model."
        : "Gemini is not configured; recommendations will use popularity and ratings instead.";
      const data = await api(`/api/providers?region=${REGION}`);
      providers = data.providers;
      renderProviders();
      setStatus(elements.serviceStatus, "Choose the services you use.", false);
    } catch (error) {
      providers = [];
      setStatus(elements.serviceStatus, error.message, true);
      elements.providers.replaceChildren();
    }
  }

  function addSuggestion(preference) {
    if (elements.suggestions.children.length >= 8) {
      setStatus(elements.recommendationStatus, "You can add up to 8 suggestions.", true);
      return;
    }
    const card = elements.suggestionTemplate.content.firstElementChild.cloneNode(true);
    const preferencesInput = card.querySelector(".suggestion-input");
    preferencesInput.value = preference || "";
    const suggestionNumber = elements.suggestions.children.length + 1;
    card.querySelector(".suggestion-label").textContent = `Suggestion ${suggestionNumber}`;
    card.querySelector(".suggestion-prompt").textContent = `What sounds good for suggestion ${suggestionNumber}?`;
    card.querySelector(".remove-suggestion").addEventListener("click", () => {
      if (elements.suggestions.children.length > 1) card.remove();
      else preferencesInput.value = "";
      Array.from(elements.suggestions.querySelectorAll(".suggestion-card")).forEach((suggestion, index) => {
        const number = index + 1;
        suggestion.querySelector(".suggestion-label").textContent = `Suggestion ${number}`;
        suggestion.querySelector(".suggestion-prompt").textContent = `What sounds good for suggestion ${number}?`;
      });
    });
    elements.suggestions.append(card);
  }

  function collectSuggestions() {
    const suggestions = Array.from(elements.suggestionPills)
      .filter((pill) => pill.getAttribute("aria-pressed") === "true")
      .map((pill) => pill.dataset.suggestion);
    suggestions.push(...Array.from(elements.suggestions.querySelectorAll(".suggestion-input"))
      .map((field) => field.value.trim())
      .filter(Boolean));
    const seen = new Set();
    return suggestions.filter((suggestion) => {
      const key = suggestion.toLocaleLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function renderResults(data) {
    elements.results.replaceChildren();
    elements.resultsSection.hidden = false;
    elements.modelBadge.textContent = data.usedModel ? "GROUP PICKS · GEMINI" : "POPULAR PICKS · TMDB";
    if (!data.recommendations.length) {
      const empty = document.createElement("p");
      empty.className = "helper";
      empty.textContent = data.message || "No matches found. Try changing your services or requests.";
      elements.results.append(empty);
      return;
    }
    data.recommendations.forEach((item) => {
      const card = document.createElement("article");
      card.className = "result-card";
      card.tabIndex = 0;
      const poster = document.createElement("img");
      poster.className = "poster";
      poster.alt = "";
      if (item.posterPath) poster.src = `https://image.tmdb.org/t/p/w185${item.posterPath}`;
      const content = document.createElement("div");
      const title = document.createElement("h3");
      title.className = "result-title";
      title.textContent = item.title;
      const meta = document.createElement("p");
      meta.className = "result-meta";
      meta.textContent = `${item.mediaType === "tv" ? "TV series" : "Movie"}${item.year ? ` · ${item.year}` : ""}${item.rating ? ` · ★ ${item.rating.toFixed(1)}` : ""}`;
      const reason = document.createElement("p");
      reason.className = "reason";
      reason.textContent = item.reason;
      const availability = document.createElement("p");
      availability.className = "availability";
      availability.textContent = item.availableOn?.length
        ? `Available on: ${item.availableOn.map((provider) => provider.name).join(", ")}`
        : "Not currently listed as included with your selected services.";
      content.append(title, meta, reason, availability);
      card.append(poster, content);
      elements.results.append(card);
    });
  }

  async function findRecommendations() {
    elements.resultsSection.hidden = true;
    setStatus(elements.recommendationStatus, "", false);
    const providerIds = selectedProviderIds();
    if (providerIds.length === 0) {
      setStatus(elements.recommendationStatus, "Select at least one streaming service first.", true);
      return;
    }
    const suggestions = collectSuggestions();
    if (suggestions.length === 0) {
      setStatus(elements.recommendationStatus, "Enter at least one suggestion for what to watch.", true);
      return;
    }
    elements.recommend.disabled = true;
    setStatus(elements.recommendationStatus, "Finding something the group might enjoy...", false);
    try {
      const data = await api("/api/recommendations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ region: REGION, providerIds, suggestions }),
      });
      renderResults(data);
      setStatus(elements.recommendationStatus, "", false);
    } catch (error) {
      setStatus(elements.recommendationStatus, error.message, true);
    } finally {
      elements.recommend.disabled = false;
    }
  }

  elements.connect.addEventListener("click", loadProviders);
  elements.backendUrl.addEventListener("change", saveSettings);
  elements.addSuggestion.addEventListener("click", () => addSuggestion(""));
  elements.recommend.addEventListener("click", findRecommendations);
  elements.suggestionPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      const selected = pill.getAttribute("aria-pressed") === "true";
      pill.setAttribute("aria-pressed", String(!selected));
    });
  });
  document.addEventListener("keydown", moveFocusWithArrows);

  addSuggestion("");
  if (storedBackend || inferredBackend) loadProviders();
})();
