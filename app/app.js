(function () {
  "use strict";

  const elements = {
    backendUrl: document.getElementById("backend-url"),
    connect: document.getElementById("connect-button"),
    region: document.getElementById("region"),
    providers: document.getElementById("provider-list"),
    serviceStatus: document.getElementById("service-status"),
    participants: document.getElementById("participants"),
    addPerson: document.getElementById("add-person"),
    recommend: document.getElementById("recommend-button"),
    recommendationStatus: document.getElementById("recommendation-status"),
    resultsSection: document.getElementById("results-section"),
    results: document.getElementById("results"),
    modelBadge: document.getElementById("model-badge"),
    llmNote: document.getElementById("llm-note"),
    participantTemplate: document.getElementById("participant-template"),
    voiceNote: document.getElementById("voice-note"),
  };

  const speechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const storedBackend = localStorage.getItem("ww-backend-url");
  const inferredBackend = location.protocol === "http:" || location.protocol === "https:" ? location.origin : "";
  elements.backendUrl.value = storedBackend || inferredBackend;
  elements.region.value = localStorage.getItem("ww-region") || "CA";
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
    const saved = new Set(JSON.parse(localStorage.getItem(`ww-provider-ids-${elements.region.value}`) || "[]").map(Number));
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
    localStorage.setItem("ww-region", elements.region.value);
  }

  function saveSettings() {
    saveBackendAndRegion();
    localStorage.setItem(`ww-provider-ids-${elements.region.value}`, JSON.stringify(selectedProviderIds()));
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
      const data = await api(`/api/providers?region=${encodeURIComponent(elements.region.value)}`);
      providers = data.providers;
      renderProviders();
      setStatus(elements.serviceStatus, "Choose the services you use.", false);
    } catch (error) {
      providers = [];
      setStatus(elements.serviceStatus, error.message, true);
      elements.providers.replaceChildren();
    }
  }

  function addParticipant(name, preferences) {
    if (elements.participants.children.length >= 8) {
      setStatus(elements.recommendationStatus, "You can add up to 8 viewers.", true);
      return;
    }
    const card = elements.participantTemplate.content.firstElementChild.cloneNode(true);
    const nameInput = card.querySelector(".person-name");
    const preferencesInput = card.querySelector(".person-preferences");
    nameInput.value = name || "";
    preferencesInput.value = preferences || "";
    card.querySelector(".remove-person").addEventListener("click", () => {
      if (elements.participants.children.length > 1) card.remove();
      else {
        nameInput.value = "";
        preferencesInput.value = "";
        nameInput.focus();
      }
    });
    const speechButton = card.querySelector(".speech-button");
    if (speechRecognition) {
      speechButton.hidden = false;
      speechButton.addEventListener("click", () => startSpeechInput(card, preferencesInput, speechButton));
    }
    elements.participants.append(card);
  }

  function startSpeechInput(card, field, button) {
    const recognition = new speechRecognition();
    const status = card.querySelector(".speech-status");
    recognition.lang = elements.region.value === "CA" ? "en-CA" : `en-${elements.region.value}`;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    button.disabled = true;
    setStatus(status, "Listening... speak now.", false);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        field.value = `${field.value.trim()}${field.value.trim() ? " " : ""}${transcript}`.slice(0, 500);
        setStatus(status, "Voice request added.", false);
      } else {
        setStatus(status, "No speech was recognized. Try again or type your request.", true);
      }
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setStatus(status, "The TV/browser denied microphone access to this app. Type your request with the remote, or try the keyboard's microphone if available.", true);
      } else if (event.error === "audio-capture") {
        setStatus(status, "No microphone is available to this app. Type your request with the remote instead.", true);
      } else {
        setStatus(status, `Speech input unavailable (${event.error || "error"}). Type your request with the remote instead.`, true);
      }
    };
    recognition.onend = () => {
      button.disabled = false;
    };
    try {
      recognition.start();
    } catch {
      button.disabled = false;
      setStatus(status, "Could not start speech input. You can type your request instead.", true);
    }
  }

  function collectParticipants() {
    return Array.from(elements.participants.querySelectorAll(".person-card")).map((card) => ({
      name: card.querySelector(".person-name").value.trim(),
      preferences: card.querySelector(".person-preferences").value.trim(),
    }));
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
      showResults();
      return;
    }
    data.recommendations.forEach((item, index) => {
      const card = document.createElement("article");
      card.className = "result-card";
      card.tabIndex = 0;
      if (index === 0) card.id = "first-result";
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
    showResults();
  }

  function showResults() {
    const firstResult = document.getElementById("first-result");
    const target = firstResult || document.getElementById("results-heading");
    target.focus();
    target.scrollIntoView({ block: "start" });
  }

  async function findRecommendations() {
    elements.resultsSection.hidden = true;
    setStatus(elements.recommendationStatus, "", false);
    const providerIds = selectedProviderIds();
    if (providerIds.length === 0) {
      setStatus(elements.recommendationStatus, "Select at least one streaming service first.", true);
      return;
    }
    const participants = collectParticipants();
    if (participants.some((person) => !person.name || !person.preferences)) {
      setStatus(elements.recommendationStatus, "Give every viewer a name and a description of what they want to watch.", true);
      return;
    }
    elements.recommend.disabled = true;
    setStatus(elements.recommendationStatus, "Finding something the group might enjoy...", false);
    try {
      const data = await api("/api/recommendations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ region: elements.region.value, providerIds, participants }),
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
  elements.region.addEventListener("change", () => {
    saveBackendAndRegion();
    loadProviders();
  });
  elements.backendUrl.addEventListener("change", saveSettings);
  elements.addPerson.addEventListener("click", () => addParticipant("", ""));
  elements.recommend.addEventListener("click", findRecommendations);

  if (speechRecognition) {
    elements.voiceNote.textContent = "Use the voice button to dictate a mood where speech recognition is supported, or type instead. TV/browser support varies.";
  } else {
    elements.voiceNote.textContent = "Speech recognition is not available in this browser. Type each viewer's request using the remote keyboard.";
  }
  addParticipant("", "");
  if (storedBackend || inferredBackend) loadProviders();
})();
