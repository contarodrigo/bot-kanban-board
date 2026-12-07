/**
 * Enables Move to, Complete, Cancel, the status selector, item drag, and the requested badge.
 * Orca lets only the owner bot change its Item (orca bot item set|done|cancel from its own chat),
 * so the board asks that bot with an `orca orchestration send --type handoff --item <n>` message
 * and shows "Movimento pedido ao <bot>" until the status changes or the request times out.
 * Upstream context: https://github.com/guilatrova/bot-kanban-board/issues/33
 */
export const itemStatusActions = true
