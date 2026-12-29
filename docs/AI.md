# AI chat and board proposals

## Chat API

`POST /api/boards/{id}/ai/chat` requires a member or admin of the board's organization (viewers get `403`) and is limited to 10 requests per user per minute. Its body contains a `message` and up to 12 previous `history` messages. Each message has a `role` (`user` or `assistant`) and `content`. The backend reads that board and sends it with the conversation to OpenRouter. Board ownership data is not sent.

The response contains `assistantText` and either `proposal: null` for a normal answer or a proposal with a `summary` and ordered `operations`.

Supported operations are `create_card`, `update_card`, `move_card`, `delete_card`, `add_column`, `rename_column`, and `delete_column`. New cards and columns receive IDs from the backend. Existing card and column IDs are checked against the current board. Operations are checked in order, so a proposal can move cards before deleting a column. A column with cards cannot be deleted.

Operations can depend on items created earlier in the same proposal. The model gives a new card or column a temporary `id` (for example `new-1`) and uses it in later operations, such as `add_column` with id `new-1` followed by `move_card` with `columnId` `new-1`. The backend replaces each temporary id with the generated UUID everywhere in the proposal, so the frontend only ever receives real ids. A temporary id that matches an existing or earlier id is rejected, and a title used as an id fails as an unknown reference. The prompt includes an exact example reply so the model keeps to the operation format.

The chat history lives in the authenticated frontend session and is bounded to the most recent 12 messages per request. Logging out removes it with the chat component. The chat route never writes board data.

## Confirmation

The sidebar displays each proposal for review. Discard only clears the proposal. Confirm applies its operations to the current UI board and saves the resulting full board through `PUT /api/boards/{id}?source=ai`, so the activity log marks the changes as AI. On success, the UI is synchronized with the API response. If saving fails, the proposal remains open and the same proposal can be retried safely.
