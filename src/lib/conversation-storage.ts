const keyFor = (docId: string) => `conversation:${docId}`;

export function readLastConversationId(docId: string) {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(keyFor(docId));
}

export function rememberConversation(docId: string, conversationId: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(keyFor(docId), conversationId);
}

export function forgetConversation(docId: string, conversationId: string) {
  if (typeof window === "undefined") return;
  if (readLastConversationId(docId) === conversationId) {
    window.localStorage.removeItem(keyFor(docId));
  }
}
