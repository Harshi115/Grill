import type { ReactNode } from "react";
const icon = (paths: ReactNode) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>;
export const icons = {
  attach: icon(<path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.8 17a1.7 1.7 0 0 1-2.4-2.4l7.4-7.3"/>),
  mic: icon(<><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></>),
  send: icon(<path d="M12 20V5M5.5 11.5 12 5l6.5 6.5"/>),
  close: icon(<path d="M6 6l12 12M18 6 6 18"/>),
  speaker: icon(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></>),
  stop: icon(<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>),
  theme: icon(<><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></>),
  file: icon(<><path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/></>)
};
