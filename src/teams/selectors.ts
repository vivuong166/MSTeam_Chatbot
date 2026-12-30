export const teamsSelectors = {
  chatMessage: 'div[data-tid="chat-pane-message"]',
  messageContent: '[data-message-content], [id^="content-"]',
  composer: '[contenteditable="true"]',
  chatIdentity: '[data-tid="chat-pane"][data-chat-id]'
} as const;
