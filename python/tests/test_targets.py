"""Who a read or a send actually reaches. No network and no real account."""
import os
import tempfile
import unittest
from types import SimpleNamespace as NS

os.environ["CHAT_MCP_DATA_DIR"] = tempfile.mkdtemp()

from chat_mcp import slack_server, telegram_server  # noqa: E402


class FakeTelegram:
    def __init__(self, *names, username=None):
        self.dialogs = [NS(id=1000 + i, name=n, entity=NS(name=n, username=username if i == 0 else None))
                        for i, n in enumerate(names)]

    async def get_entity(self, target):
        for d in self.dialogs:
            if target == d.id or (d.entity.username and target == "@" + d.entity.username):
                return d.entity
        if isinstance(target, int) or target.isdigit():
            raise ValueError("unknown id")
        # What Telegram really does with a bare word: the public username wins.
        return NS(name="A stranger")

    async def iter_dialogs(self, limit=None):
        for d in self.dialogs:
            yield d


class TelegramTargets(unittest.IsolatedAsyncioTestCase):
    async def name(self, client, chat):
        return (await telegram_server.resolve(client, chat)).name

    async def test_bare_name_is_the_users_own_chat(self):
        self.assertEqual(await self.name(FakeTelegram("Priya Sharma"), "Priya"), "Priya Sharma")

    async def test_unknown_name_is_not_a_stranger(self):
        with self.assertRaisesRegex(ValueError, "No chat"):
            await self.name(FakeTelegram("Ravi"), "Priya")

    async def test_ambiguous_name_is_refused(self):
        with self.assertRaisesRegex(ValueError, "Ann Lee.*Joanna"):
            await self.name(FakeTelegram("Ann Lee", "Joanna"), "ann")

    async def test_exact_name_wins(self):
        self.assertEqual(await self.name(FakeTelegram("Joanna", "Ann"), "ann"), "Ann")

    async def test_ids_and_usernames(self):
        c = FakeTelegram("Ravi", "2024", username="ravi_k")
        got = [await self.name(c, x) for x in ("@ravi_k", "ravi_k", "1000", "2024")]
        self.assertEqual(got, ["Ravi", "Ravi", "Ravi", "2024"])


class SlackTargets(unittest.TestCase):
    def test_ambiguous_channel_is_refused_with_a_workspace(self):
        chans = [{"id": "C1", "name": "eng-ops"}, {"id": "C2", "name": "ops-alerts"}]
        client = NS(conversations_list=lambda **_: {"channels": chans})
        slack_server._ws.clear()
        slack_server._ws["Acme"] = {"client": client}
        with self.assertRaisesRegex(ValueError, "eng-ops.*ops-alerts"):
            slack_server.resolve("ops", "Acme")
        self.assertEqual(slack_server.resolve("eng-ops", "Acme")[2], "C1")


if __name__ == "__main__":
    unittest.main()
