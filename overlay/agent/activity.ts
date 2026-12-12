// Compact live activity pill shown in the visible browser window while the AI works.
// Lives in document.body (outside #map so it is never saved in .map files) and is suppressed during screenshots/exports.
import { config } from "./config";

export type ActivityStatus = "idle" | "working" | "done" | "error";

export interface ActivityPayload {
  status: ActivityStatus;
  label?: string;
  detail?: string;
}

export interface ActivityState {
  visible: boolean;
  hidden: boolean;
  status: ActivityStatus;
  label: string;
  detail: string;
}

const BANNER_ID = "fmgAgentActivity";
const STYLE_ID = "fmgAgentActivityStyle";
const AGENT_UI_ATTR = "data-fmg-agent-ui";

let currentStatus: ActivityStatus = "idle";
let currentLabel = "";
let currentDetail = "";
let isVisible = false;
let captureHidden = false;
let lingerTimer: number | null = null;

function clip(value: string | undefined): string {
  if (!value) return "";
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > config.activityTextMax ? `${clean.slice(0, config.activityTextMax - 1)}…` : clean;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.setAttribute(AGENT_UI_ATTR, "true");
  style.textContent = `
@keyframes fmgAgentPulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.35); opacity: 0.45; }
}
#${BANNER_ID} {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: ${config.activityZIndex};
  pointer-events: none;
  user-select: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(76vw, 640px);
  padding: 6px 14px;
  border-radius: 999px;
  background: ${config.activityBg};
  border: 1px solid ${config.activityBorder};
  color: ${config.activityText};
  font: 600 12.5px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  letter-spacing: 0.01em;
  box-shadow: 0 4px 18px ${config.activityBg};
  backdrop-filter: blur(6px);
  transition: opacity 180ms ease;
  opacity: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${BANNER_ID} .fmg-act-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
}
#${BANNER_ID}[data-status="working"] .fmg-act-dot {
  background: ${config.activityBusyColor};
  animation: fmgAgentPulse 1.1s ease-in-out infinite;
}
#${BANNER_ID}[data-status="done"] .fmg-act-dot {
  background: ${config.activityDoneColor};
}
#${BANNER_ID}[data-status="error"] .fmg-act-dot {
  background: ${config.activityErrorColor};
}
#${BANNER_ID} .fmg-act-label {
  overflow: hidden;
  text-overflow: ellipsis;
}
#${BANNER_ID} .fmg-act-detail {
  color: ${config.activityDetailColor};
  font-weight: 400;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;
  document.head.append(style);
}

function ensureBanner(): { root: HTMLDivElement; labelEl: HTMLSpanElement; detailEl: HTMLSpanElement } {
  ensureStyle();
  let root = document.getElementById(BANNER_ID) as HTMLDivElement | null;
  if (!root) {
    root = document.createElement("div");
    root.id = BANNER_ID;
    root.setAttribute(AGENT_UI_ATTR, "true");
    root.setAttribute("aria-live", "polite");
    const dot = document.createElement("span");
    dot.className = "fmg-act-dot";
    const labelEl = document.createElement("span");
    labelEl.className = "fmg-act-label";
    const detailEl = document.createElement("span");
    detailEl.className = "fmg-act-detail";
    root.append(dot, labelEl, detailEl);
    document.body.append(root);
  }
  return {
    root,
    labelEl: root.querySelector(".fmg-act-label") as HTMLSpanElement,
    detailEl: root.querySelector(".fmg-act-detail") as HTMLSpanElement
  };
}

function applyDisplay(root: HTMLDivElement): void {
  if (captureHidden || !isVisible) {
    root.style.setProperty("display", "none", "important");
    root.style.opacity = "0";
  } else {
    root.style.removeProperty("display");
    root.style.opacity = "1";
  }
}

function clearLinger(): void {
  if (lingerTimer !== null) {
    window.clearTimeout(lingerTimer);
    lingerTimer = null;
  }
}

/** Updates the live activity pill shown to the person watching the browser window. */
export function setActivity(payload: ActivityPayload): ActivityState {
  clearLinger();
  const status = payload.status;
  currentStatus = status;
  if (status === "idle") {
    isVisible = false;
    currentLabel = "";
    currentDetail = "";
    const existing = document.getElementById(BANNER_ID) as HTMLDivElement | null;
    if (existing) applyDisplay(existing);
    return getActivity();
  }
  currentLabel = clip(payload.label) || "Agent";
  currentDetail = clip(payload.detail);
  isVisible = true;
  const { root, labelEl, detailEl } = ensureBanner();
  root.setAttribute("data-status", status);
  labelEl.textContent = currentLabel;
  detailEl.textContent = currentDetail ? `· ${currentDetail}` : "";
  detailEl.style.display = currentDetail ? "" : "none";
  applyDisplay(root);
  if (status === "done" || status === "error") {
    lingerTimer = window.setTimeout(() => {
      lingerTimer = null;
      if (currentStatus === "done" || currentStatus === "error") {
        isVisible = false;
        const el = document.getElementById(BANNER_ID) as HTMLDivElement | null;
        if (el) applyDisplay(el);
      }
    }, config.activityLingerMs);
  }
  return getActivity();
}

/** Temporarily hides the live activity pill while a screenshot or export is captured. */
export function setActivityHidden(hidden: boolean): void {
  captureHidden = hidden;
  const existing = document.getElementById(BANNER_ID) as HTMLDivElement | null;
  if (existing) applyDisplay(existing);
}

/** Current state of the live activity pill (used by tests and diagnostics). */
export function getActivity(): ActivityState {
  return {
    visible: isVisible && !captureHidden,
    hidden: captureHidden,
    status: currentStatus,
    label: currentLabel,
    detail: currentDetail
  };
}
