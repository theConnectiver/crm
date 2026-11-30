import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { AccountSelect, SaveStatus } from "./common";
import { useT } from "./text";
import type { AutoReply, SettingsAccount, SettingsApi } from "./settingsApi";

type Props = {
  api: SettingsApi;
  accounts: SettingsAccount[];
  accountId: string;
  onAccount: (accountId: string) => void;
};

type Form = {
  isEnabled: boolean;
  from: string;
  to: string;
  subject: string;
  body: string;
};

const BLANK: Form = {
  isEnabled: false,
  from: "",
  to: "",
  subject: "",
  body: "",
};

const toForm = (v: AutoReply): Form => ({
  isEnabled: v.isEnabled,
  from: v.fromDate?.slice(0, 10) ?? "",
  to: v.toDate?.slice(0, 10) ?? "",
  subject: v.subject ?? "",
  body: v.textBody ?? "",
});

/** The first day starts at midnight and the last day ends at its last second. */
const toAutoReply = (f: Form): AutoReply => ({
  isEnabled: f.isEnabled,
  fromDate: f.from ? `${f.from}T00:00:00Z` : null,
  toDate: f.to ? `${f.to}T23:59:59Z` : null,
  subject: f.subject.trim() || null,
  textBody: f.body.trim() || null,
});

/** The vacation response of the mailbox: on or off, its period, subject and message. */
export const AutoReplyPanel = ({
  api,
  accounts,
  accountId,
  onAccount,
}: Props) => {
  const t = useT();
  const [form, setForm] = useState<Form>(BLANK);
  const [state, setState] = useState("idle");

  useEffect(() => {
    let live = true;
    setForm(BLANK);
    api
      .autoReply(accountId)
      .then((value) => {
        if (!live) return;
        setForm(toForm(value));
        setState("idle");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [api, accountId]);

  const set = (patch: Partial<Form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setState("idle");
  };

  const needsMessage = form.isEnabled && form.body.trim() === "";
  const backwards = form.from !== "" && form.to !== "" && form.to < form.from;

  const save = async () => {
    try {
      setForm(toForm(await api.saveAutoReply(accountId, toAutoReply(form))));
      setState("saved");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="flex max-w-[620px] flex-col gap-4">
      <AccountSelect
        accounts={accounts}
        value={accountId}
        onChange={onAccount}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={form.isEnabled}
          onChange={(e) => set({ isEnabled: e.target.checked })}
        />
        <span>{t("auto_reply.enable")}</span>
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-4">
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          {t("auto_reply.from")}
          <Input
            type="date"
            value={form.from}
            onChange={(e) => set({ from: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          {t("auto_reply.to")}
          <Input
            type="date"
            value={form.to}
            onChange={(e) => set({ to: e.target.value })}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {t("auto_reply.subject")}
        <Input
          value={form.subject}
          maxLength={255}
          onChange={(e) => set({ subject: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {t("auto_reply.message")}
        <Textarea
          rows={5}
          value={form.body}
          onChange={(e) => set({ body: e.target.value })}
        />
      </label>
      {needsMessage && (
        <p className="text-[13px] text-muted-foreground">
          {t("auto_reply.needs_message")}
        </p>
      )}
      {backwards && (
        <p className="text-[13px] text-muted-foreground">
          {t("auto_reply.backwards")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => void save()}
          disabled={needsMessage || backwards}
        >
          {t("save")}
        </Button>
        <SaveStatus state={state} />
      </div>
    </div>
  );
};
