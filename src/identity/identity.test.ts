import assert from "node:assert/strict";
import test from "node:test";
import { localConversationKey } from "./localIdentity";
import { teamsIdentityKeys } from "./teamsIdentityKeys";

const person = {
  tenantId: "11111111-1111-1111-1111-111111111111",
  accountObjectId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  conversationId: "19:personal-chat@thread.tacv2",
  conversationType: "personal",
  channelId: "msteams"
};

test("separates local sources and manual transcripts for the same supplied key", () => {
  const agent = localConversationKey("teams", "same-test-key", "agent");
  assert.equal(agent, localConversationKey("teams", "same-test-key", "agent"));
  assert.notEqual(agent, localConversationKey("api", "same-test-key", "agent"));
  assert.notEqual(agent, localConversationKey("teams", "same-test-key", "transcript"));
  assert.notEqual(agent, localConversationKey("teams", "other-test-key", "agent"));
});

test("models stable Teams principal and separate conversation keys using synthetic identities", () => {
  const first = teamsIdentityKeys(person);
  const same = teamsIdentityKeys({ ...person, accountObjectId: person.accountObjectId.toUpperCase() });
  assert.deepEqual(first, same);
  const otherChat = teamsIdentityKeys({ ...person, conversationId: "19:second-chat@thread.tacv2" });
  assert.equal(first.principalKey, otherChat.principalKey);
  assert.notEqual(first.conversationKey, otherChat.conversationKey);
  assert.notEqual(first.principalKey, teamsIdentityKeys({ ...person, accountObjectId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }).principalKey);
  assert.notEqual(first.principalKey, teamsIdentityKeys({ ...person, tenantId: "22222222-2222-2222-2222-222222222222" }).principalKey);
});

test("rejects incomplete identity fields, group chats and other channels", () => {
  for (const invalid of [
    { ...person, tenantId: "" }, { ...person, accountObjectId: "unknown" },
    { ...person, conversationId: "" }, { ...person, conversationId: " 19:chat" },
    { ...person, conversationType: "groupChat" }, { ...person, isGroup: true }, { ...person, channelId: "api" }
  ]) assert.throws(() => teamsIdentityKeys(invalid), /invalid Teams identity/);
});
