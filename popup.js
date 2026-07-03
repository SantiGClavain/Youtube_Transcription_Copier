const copyButton = document.querySelector("#copyButton");
const copyWithTimestampsButton = document.querySelector("#copyWithTimestampsButton");
const includeTitleCheckbox = document.querySelector("#includeTitleCheckbox");
const includeUrlCheckbox = document.querySelector("#includeUrlCheckbox");
const debugButton = document.querySelector("#debugButton");
const message = document.querySelector("#message");
const stateBadge = document.querySelector("#stateBadge");

copyButton.addEventListener("click", () => copyCurrentTranscript(false));
copyWithTimestampsButton.addEventListener("click", () => copyCurrentTranscript(true));
debugButton.addEventListener("click", copyDebugInfo);

async function copyCurrentTranscript(includeTimestamps) {
  const includeTitle = includeTitleCheckbox.checked;
  const includeUrl = includeUrlCheckbox.checked;

  setBusy("Buscando", "Analizando la pestaña activa...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab?.id || !isYouTubeVideoUrl(tab.url)) {
      throw new Error("La pestaña activa no parece ser un vídeo de YouTube.");
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: extractYouTubeTranscript,
      args: [{ includeTimestamps, includeTitle, includeUrl }]
    });

    if (!result?.ok) {
      throw new Error(result?.error || "No se pudo encontrar una transcripción para este vídeo.");
    }

    await navigator.clipboard.writeText(result.text);
    const language = result.language ? ` (${result.language})` : "";
    const mode = includeTimestamps ? " con timestamps" : "";
    setIdle("Copiado", `Transcripción${mode} copiada: ${result.lineCount} líneas${language}.`);
  } catch (error) {
    setIdle("Error", error.message || "No se pudo copiar la transcripción.");
  }
}

async function copyDebugInfo() {
  setBusy("Debug", "Copiando diagnóstico...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab?.id || !isYouTubeVideoUrl(tab.url)) {
      throw new Error("La pestaña activa no parece ser un vídeo de YouTube.");
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: collectYouTubeTranscriptDebugInfo
    });

    await navigator.clipboard.writeText(result || "No se pudo recoger diagnóstico.");
    setIdle("Copiado", "Diagnóstico copiado. Pégamelo aquí y lo ajusto.");
  } catch (error) {
    setIdle("Error", error.message || "No se pudo copiar el diagnóstico.");
  }
}

function isYouTubeVideoUrl(rawUrl) {
  if (!rawUrl) {
    return false;
  }

  try {
    const url = new URL(rawUrl);
    return (
      (url.hostname === "www.youtube.com" ||
        url.hostname === "youtube.com" ||
        url.hostname === "m.youtube.com") &&
      url.pathname === "/watch" &&
      url.searchParams.has("v")
    ) || (
      url.hostname === "youtu.be" &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

function setBusy(badge, text) {
  copyButton.disabled = true;
  copyWithTimestampsButton.disabled = true;
  includeTitleCheckbox.disabled = true;
  includeUrlCheckbox.disabled = true;
  debugButton.disabled = true;
  stateBadge.textContent = badge;
  message.textContent = text;
}

function setIdle(badge, text) {
  copyButton.disabled = false;
  copyWithTimestampsButton.disabled = false;
  includeTitleCheckbox.disabled = false;
  includeUrlCheckbox.disabled = false;
  debugButton.disabled = false;
  stateBadge.textContent = badge;
  message.textContent = text;
}

function collectYouTubeTranscriptDebugInfo() {
  const buttonTexts = [...document.querySelectorAll("button, tp-yt-paper-button, yt-button-shape button")]
    .map((button) => ({
      text: clean(button.textContent),
      aria: clean(button.getAttribute("aria-label")),
      title: clean(button.getAttribute("title"))
    }))
    .filter((item) => {
      const haystack = `${item.text} ${item.aria} ${item.title}`.toLowerCase();
      return haystack.includes("trans") || haystack.includes("mas") ||
        haystack.includes("más") || haystack.includes("more");
    })
    .slice(0, 40);

  const transcriptLikeNodes = [...document.querySelectorAll("*")]
    .filter((node) => {
      const name = node.localName || "";
      const id = node.id || "";
      const className = typeof node.className === "string" ? node.className : "";
      const haystack = `${name} ${id} ${className}`.toLowerCase();
      return haystack.includes("transcript") || haystack.includes("segment") ||
        haystack.includes("caption");
    })
    .map((node) => ({
      tag: node.localName,
      id: node.id || "",
      className: typeof node.className === "string" ? node.className : "",
      text: clean(node.textContent).slice(0, 400)
    }))
    .filter((item) => item.text || item.id || item.className)
    .slice(0, 60);

  const playerTracks =
    window.ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  const initialDataText = JSON.stringify(window.ytInitialData || {});

  return JSON.stringify({
    url: location.href,
    title: document.title,
    hasYtcfg: Boolean(window.ytcfg),
    hasInnertubeApiKey: Boolean(window.ytcfg?.get?.("INNERTUBE_API_KEY")),
    captionTracks: playerTracks.map((track) => ({
      name: track.name?.simpleText || "",
      languageCode: track.languageCode || "",
      kind: track.kind || "",
      hasBaseUrl: Boolean(track.baseUrl)
    })),
    initialDataHasGetTranscriptEndpoint: initialDataText.includes("getTranscriptEndpoint"),
    initialDataHasTranscriptSegmentRenderer: initialDataText.includes("transcriptSegmentRenderer"),
    initialDataHasTranscriptCueRenderer: initialDataText.includes("transcriptCueRenderer"),
    buttons: buttonTexts,
    transcriptLikeNodes
  }, null, 2);

  function clean(value) {
    return (value || "").replace(/\s+/g, " ").trim();
  }
}

async function extractYouTubeTranscript(options = {}) {
  const includeTimestamps = Boolean(options.includeTimestamps);
  const includeTitle = Boolean(options.includeTitle);
  const includeUrl = Boolean(options.includeUrl);
  const debug = [];

  try {
    const panelTranscript = await getTranscriptFromPanelEndpoint();
    debug.push(`endpoint panel: ${panelTranscript.lines.length} líneas`);

    if (panelTranscript.lines.length) {
      return {
        ok: true,
        text: formatTranscriptText(panelTranscript.lines, includeTimestamps),
        lineCount: panelTranscript.lines.length,
        language: panelTranscript.language
      };
    }

    const domTranscript = await getTranscriptFromDomPanel();
    debug.push(`panel DOM: ${domTranscript.lines.length} líneas`);

    if (domTranscript.lines.length) {
      return {
        ok: true,
        text: formatTranscriptText(domTranscript.lines, includeTimestamps),
        lineCount: domTranscript.lines.length,
        language: domTranscript.language
      };
    }

    const playerResponse = getPlayerResponse();
    const tracks =
      playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    debug.push(`pistas captions: ${tracks.length}`);

    if (!tracks.length) {
      return {
        ok: false,
        error: "Este vídeo no expone pistas de transcripción o subtítulos."
      };
    }

    const preferredTrack = pickBestCaptionTrack(tracks);
    const captionTranscript = await getTranscriptFromCaptionTracks(tracks, debug);
    const lines = captionTranscript.lines;

    const response = { ok: true, status: 200 };

    if (!lines.length) {
      return {
        ok: false,
        error: `La pista encontrada estaba vacía. ${debug.slice(-8).join(" | ")}`
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        error: `YouTube respondió con HTTP ${response.status} al pedir la transcripción.`
      };
    }

    if (!lines.length) {
      return {
        ok: false,
        error: "La pista encontrada estaba vacía."
      };
    }

    return {
      ok: true,
      text: formatTranscriptText(lines, includeTimestamps),
      lineCount: lines.length,
      language: captionTranscript.language
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message || "Error inesperado leyendo la transcripción."
    };
  }

  function getPlayerResponse() {
    if (window.ytInitialPlayerResponse) {
      return window.ytInitialPlayerResponse;
    }

    for (const script of document.scripts) {
      const text = script.textContent || "";
      const marker = "ytInitialPlayerResponse = ";
      const start = text.indexOf(marker);

      if (start === -1) {
        continue;
      }

      const jsonStart = start + marker.length;
      const jsonEnd = text.indexOf(";</script>", jsonStart);
      const rawJson = jsonEnd === -1 ? text.slice(jsonStart) : text.slice(jsonStart, jsonEnd);

      try {
        return JSON.parse(rawJson.trim().replace(/;$/, ""));
      } catch {
        const balancedJson = takeBalancedJson(rawJson);

        if (balancedJson) {
          return JSON.parse(balancedJson);
        }
      }
    }

    return null;
  }

  function formatTranscriptText(lines, includeTimestamps) {
    const transcriptText = lines
      .map((line) => {
        if (typeof line === "string") {
          return line;
        }

        if (includeTimestamps && line.timestamp) {
          return `[${line.timestamp}] ${line.text}`;
        }

        return line.text;
      })
      .filter(Boolean)
      .join("\n");

    const header = getVideoHeader();

    if (!header) {
      return transcriptText;
    }

    return `${header}\n\n${transcriptText}`;
  }

  function getVideoHeader() {
    const headerLines = [];

    if (includeTitle) {
      headerLines.push(`Título: ${getVideoTitle()}`);
    }

    if (includeUrl) {
      headerLines.push(`Enlace: ${getCanonicalVideoUrl()}`);
    }

    return headerLines.join("\n");
  }

  function getVideoTitle() {
    return (
      document.querySelector("h1 yt-formatted-string")?.textContent ||
      document.querySelector("h1")?.textContent ||
      document.title.replace(/\s+-\s+YouTube$/, "")
    ).trim();
  }

  function getCanonicalVideoUrl() {
    const url = new URL(location.href);

    if (url.hostname === "youtu.be") {
      return url.href;
    }

    const videoId = url.searchParams.get("v");

    if (!videoId) {
      return url.href;
    }

    return `https://www.youtube.com/watch?v=${videoId}`;
  }

  function getInitialData() {
    if (window.ytInitialData) {
      return window.ytInitialData;
    }

    for (const script of document.scripts) {
      const text = script.textContent || "";
      const marker = "ytInitialData = ";
      const start = text.indexOf(marker);

      if (start === -1) {
        continue;
      }

      const jsonStart = start + marker.length;
      const rawJson = text.slice(jsonStart);

      try {
        return JSON.parse(rawJson.trim().replace(/;$/, ""));
      } catch {
        const balancedJson = takeBalancedJson(rawJson);

        if (balancedJson) {
          return JSON.parse(balancedJson);
        }
      }
    }

    return null;
  }

  async function getTranscriptFromPanelEndpoint() {
    const params = findTranscriptParams(getInitialData());

    if (!params) {
      return { lines: [], language: "" };
    }

    const apiKey = getInnertubeApiKey();

    if (!apiKey) {
      return { lines: [], language: "" };
    }

    const response = await fetch(`/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        context: getInnertubeContext(),
        params
      })
    });

    if (!response.ok) {
      return { lines: [], language: "" };
    }

    const data = await response.json();
    return parseTranscriptPanel(data);
  }

  function findTranscriptParams(root) {
    return findFirst(root, (value) => {
      if (value?.getTranscriptEndpoint?.params) {
        return value.getTranscriptEndpoint.params;
      }

      return null;
    });
  }

  function getInnertubeApiKey() {
    return (
      window.ytcfg?.get?.("INNERTUBE_API_KEY") ||
      findYtcfgValue("INNERTUBE_API_KEY")
    );
  }

  function getInnertubeContext() {
    return (
      window.ytcfg?.get?.("INNERTUBE_CONTEXT") ||
      {
        client: {
          clientName: "WEB",
          clientVersion: "2.20260703.00.00"
        }
      }
    );
  }

  function findYtcfgValue(key) {
    for (const script of document.scripts) {
      const text = script.textContent || "";
      const pattern = new RegExp(`"${key}"\\s*:\\s*("[^"]+"|\\{[\\s\\S]*?\\}|\\[[\\s\\S]*?\\])`);
      const match = text.match(pattern);

      if (!match) {
        continue;
      }

      try {
        return JSON.parse(match[1]);
      } catch {
        return match[1].replace(/^"|"$/g, "");
      }
    }

    return null;
  }

  function parseTranscriptPanel(data) {
    const cues = [];
    collectTranscriptCues(data, cues);

    const lines = cues
      .map((cue) => cleanTranscriptLine(cue))
      .filter(Boolean);

    const language =
      findFirst(data, (value) => value?.languageCode || value?.label?.simpleText) || "";

    return { lines, language };
  }

  async function getTranscriptFromDomPanel() {
    let lines = scrapeTranscriptLinesFromDom();

    if (lines.length) {
      return { lines, language: "" };
    }

    clickMoreDescriptionButton();
    await wait(300);
    clickTranscriptButton();
    await wait(1200);

    lines = scrapeTranscriptLinesFromDom();
    return { lines, language: "" };
  }

  function clickMoreDescriptionButton() {
    const buttons = [...document.querySelectorAll("button, tp-yt-paper-button, yt-button-shape button")];
    const moreButton = buttons.find((button) => {
      const text = normalizedVisibleText(button);
      const label = normalizedVisibleTextFromAttributes(button);
      return text === "more" || text === "...more" || text === "mas" || text === "...mas" ||
        text.includes("mostrar mas") || text.includes("show more") ||
        label.includes("mostrar mas") || label.includes("show more");
    });

    moreButton?.click();
  }

  function clickTranscriptButton() {
    const buttons = [...document.querySelectorAll("button, tp-yt-paper-button, yt-button-shape button")];
    const transcriptButton = buttons.find((button) => {
      const text = normalizedVisibleText(button);
      const label = normalizedVisibleTextFromAttributes(button);
      return text.includes("transcript") || text.includes("transcripcion") ||
        label.includes("transcript") || label.includes("transcripcion");
    });

    transcriptButton?.click();
  }

  function scrapeTranscriptLinesFromDom() {
    const segmentNodes = [
      ...document.querySelectorAll("transcript-segment-view-model"),
      ...document.querySelectorAll("ytd-transcript-segment-renderer"),
      ...document.querySelectorAll("ytd-transcript-segment-list-renderer [role='button']"),
      ...document.querySelectorAll("ytd-transcript-segment-list-renderer yt-formatted-string"),
      ...document.querySelectorAll("yt-list-item-view-model")
    ];

    return segmentNodes
      .map((node) => {
        const textNode =
          node.querySelector(".segment-text") ||
          node.querySelector("[class*='segment-text']") ||
          node.querySelector("[id='segment-text']") ||
          node.querySelector("[class*='cue']") ||
          node.querySelector("yt-formatted-string");
        const timestamp = getTranscriptTimestamp(node);
        const rawText = textNode?.textContent || textWithoutTimestampNodes(node);

        return {
          timestamp,
          text: cleanTranscriptLine(rawText)
        };
      })
      .filter((line) => line.text)
      .filter((line, index, lines) =>
        lines.findIndex((candidate) => candidate.timestamp === line.timestamp && candidate.text === line.text) === index);
  }

  function getTranscriptTimestamp(node) {
    const timestampNode =
      node.querySelector("[class*='Timestamp']:not([class*='A11y'])") ||
      node.querySelector("[class*='timestamp']:not([class*='A11y'])") ||
      node.querySelector("[id*='timestamp']");
    const timestamp = timestampNode?.textContent || (node.textContent || "").match(/\d{1,2}:\d{2}(?::\d{2})?/)?.[0] || "";

    return normalizeCaptionText(timestamp);
  }

  function textWithoutTimestampNodes(node) {
    const clone = node.cloneNode(true);
    clone
      .querySelectorAll("[class*='Timestamp'], [class*='timestamp'], [id*='timestamp']")
      .forEach((timestampNode) => timestampNode.remove());

    return clone.textContent || "";
  }

  function cleanTranscriptLine(text) {
    return normalizeCaptionText(text
      .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s*/, "")
      .replace(/^\s*(?:\d+\s+)?(?:segundo|segundos|minuto|minutos)(?:\s+y\s+\d+\s+segundos?)?\s*/i, "")
      .replace(/^\s*\d+\s+segundos\s*/i, "")
      .replace(/^\s*\d+\s+minutos?(?:\s+y\s+\d+\s+segundos?)?\s*/i, "")
      .replace(/\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/, ""));
  }

  function normalizedVisibleText(element) {
    return (element.textContent || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function normalizedVisibleTextFromAttributes(element) {
    return [
      element.getAttribute("aria-label"),
      element.getAttribute("title")
    ]
      .filter(Boolean)
      .join(" ")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function collectTranscriptCues(value, cues) {
    if (!value || typeof value !== "object") {
      return;
    }

    if (value.transcriptCueRenderer) {
      const cue = value.transcriptCueRenderer.cue;
      const text = textFromRuns(cue);

      if (text) {
        cues.push(text);
      }
    }

    if (value.transcriptSegmentRenderer) {
      const segment = value.transcriptSegmentRenderer;
      const text = textFromRuns(segment.snippet || segment.cue || segment);

      if (text) {
        cues.push(text);
      }
    }

    if (value.transcriptSectionHeaderRenderer) {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((item) => collectTranscriptCues(item, cues));
      return;
    }

    Object.values(value).forEach((item) => collectTranscriptCues(item, cues));
  }

  function textFromRuns(value) {
    if (!value) {
      return "";
    }

    if (typeof value === "string") {
      return value;
    }

    if (typeof value.simpleText === "string") {
      return value.simpleText;
    }

    if (typeof value.text === "string") {
      return value.text;
    }

    if (typeof value.content === "string") {
      return value.content;
    }

    if (Array.isArray(value.runs)) {
      return value.runs.map((run) => run.text || "").join("");
    }

    if (Array.isArray(value)) {
      return value.map((item) => textFromRuns(item)).join("");
    }

    return "";
  }

  function findFirst(value, picker) {
    const picked = picker(value);

    if (picked) {
      return picked;
    }

    if (!value || typeof value !== "object") {
      return null;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        const result = findFirst(item, picker);

        if (result) {
          return result;
        }
      }

      return null;
    }

    for (const item of Object.values(value)) {
      const result = findFirst(item, picker);

      if (result) {
        return result;
      }
    }

    return null;
  }

  function takeBalancedJson(source) {
    const firstBrace = source.indexOf("{");

    if (firstBrace === -1) {
      return "";
    }

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = firstBrace; index < source.length; index += 1) {
      const char = source[index];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === "\"") {
          inString = false;
        }

        continue;
      }

      if (char === "\"") {
        inString = true;
      } else if (char === "{") {
        depth += 1;
      } else if (char === "}") {
        depth -= 1;

        if (depth === 0) {
          return source.slice(firstBrace, index + 1);
        }
      }
    }

    return "";
  }

  function pickBestCaptionTrack(tracks) {
    const manualTracks = tracks.filter((track) => track.kind !== "asr");
    const candidates = manualTracks.length ? manualTracks : tracks;
    const pageLanguage = document.documentElement.lang?.toLowerCase() || "";
    const preferredLanguage = pageLanguage.startsWith("es") ? "es" : "en";

    return (
      candidates.find((track) => track.languageCode === preferredLanguage) ||
      candidates.find((track) => track.languageCode?.startsWith("es")) ||
      candidates.find((track) => track.languageCode?.startsWith("en")) ||
      candidates[0]
    );
  }

  async function getTranscriptFromCaptionTracks(tracks, debug) {
    const orderedTracks = orderCaptionTracks(tracks);
    const formats = ["json3", "srv3", "vtt", ""];

    for (const track of orderedTracks) {
      const language = track.name?.simpleText || track.languageCode || "";

      for (const format of formats) {
        const transcriptUrl = new URL(track.baseUrl);

        if (format) {
          transcriptUrl.searchParams.set("fmt", format);
        }

        try {
          const response = await fetch(transcriptUrl.toString(), { credentials: "include" });
          const payload = await response.text();
          const lines = parseCaptionPayload(payload);
          debug.push(`${language || "sin idioma"} ${format || "original"}: HTTP ${response.status}, ${payload.length} caracteres, ${lines.length} líneas`);

          if (response.ok && lines.length) {
            return { lines, language };
          }
        } catch (error) {
          debug.push(`${language || "sin idioma"} ${format || "original"}: ${error.message}`);
        }
      }
    }

    return { lines: [], language: "" };
  }

  function orderCaptionTracks(tracks) {
    const preferredTrack = pickBestCaptionTrack(tracks);
    return [
      preferredTrack,
      ...tracks.filter((track) => track !== preferredTrack)
    ];
  }

  function parseCaptionPayload(payload) {
    const jsonLines = parseCaptionJson(payload);

    if (jsonLines.length) {
      return jsonLines;
    }

    const xmlLines = parseCaptionXml(payload);

    if (xmlLines.length) {
      return xmlLines;
    }

    return parseCaptionVtt(payload);
  }

  function parseCaptionJson(payload) {
    try {
      const data = JSON.parse(payload);
      const events = Array.isArray(data.events) ? data.events : [];

      return events
        .map((event) => {
          const segments = Array.isArray(event.segs) ? event.segs : [];
          return segments.map((segment) => segment.utf8 || "").join("");
        })
        .map((text) => normalizeCaptionText(text))
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  function parseCaptionXml(xml) {
    let captions = collectXmlTagText(xml, "text");

    if (!captions.length) {
      captions = collectXmlTagText(xml, "p");
    }

    return captions
      .map((text) => normalizeCaptionText(text))
      .filter(Boolean);
  }

  function collectXmlTagText(xml, tagName) {
    const tagPattern = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "gi");
    const matches = [];
    let match = tagPattern.exec(xml);

    while (match) {
      matches.push(match[1]);
      match = tagPattern.exec(xml);
    }

    return matches;
  }

  function parseCaptionVtt(vtt) {
    return vtt
      .split(/\r?\n\r?\n/g)
      .map((block) => block
        .split(/\r?\n/g)
        .filter((line) => line && !line.startsWith("WEBVTT") && !line.includes("-->"))
        .join(" "))
      .map((text) => normalizeCaptionText(text.replace(/<[^>]+>/g, "")))
      .filter(Boolean);
  }

  function normalizeCaptionText(text) {
    return decodeHtmlEntities(text)
      .replace(/\s+/g, " ")
      .replace(/\s+([,.!?;:])/g, "$1")
      .trim();
  }

  function decodeHtmlEntities(text) {
    const namedEntities = {
      amp: "&",
      apos: "'",
      gt: ">",
      lt: "<",
      nbsp: " ",
      quot: "\""
    };

    return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
      const normalizedCode = code.toLowerCase();

      if (normalizedCode.startsWith("#x")) {
        return String.fromCodePoint(parseInt(normalizedCode.slice(2), 16));
      }

      if (normalizedCode.startsWith("#")) {
        return String.fromCodePoint(parseInt(normalizedCode.slice(1), 10));
      }

      return namedEntities[normalizedCode] || entity;
    });
  }
}



