import { useEffect, useState } from "react";

import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { AccountSelect, SaveStatus, TextArea } from "./common";
import { htmlToPlain, textToHtml, useT } from "./text";
import type {
  SettingsAccount,
  SettingsApi,
  SettingsIdentity,
} from "./settingsApi";
import { IconAction } from "../misc/IconAction";

type Props = {
  api: SettingsApi;
  accounts: SettingsAccount[];
  accountId: string;
  onAccount: (accountId: string) => void;
};

/** The signature of each address of the mailbox; the composer adds it to every new message. */
export const SignaturePanel = ({
  api,
  accounts,
  accountId,
  onAccount,
}: Props) => {
  const t = useT();
  const [identities, setIdentities] = useState<SettingsIdentity[]>();
  const [identityId, setIdentityId] = useState("");
  const [text, setText] = useState("");
  const [state, setState] = useState("idle");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setIdentities(undefined);
    setLoadError(null);
    api
      .identities(accountId)
      .then((list) => {
        if (!live) return;
        setIdentities(list);
        setIdentityId(list[0]?.id ?? "");
        setText(htmlToPlain(list[0]?.signatureHtml ?? ""));
        setState("idle");
      })
      .catch((error) => live && setLoadError(error ?? new Error("failed")));
    return () => {
      live = false;
    };
  }, [api, accountId, attempt]);

  const pick = (identity: SettingsIdentity) => {
    setIdentityId(identity.id);
    setText(htmlToPlain(identity.signatureHtml));
    setState("idle");
  };

  const save = async () => {
    try {
      const { signatureHtml } = await api.saveSignature(
        accountId,
        identityId,
        textToHtml(text),
      );
      setIdentities((list) =>
        list?.map((i) => (i.id === identityId ? { ...i, signatureHtml } : i)),
      );
      setState("saved");
    } catch {
      setState("failed");
    }
  };

  if (loadError) {
    return (
      <ErrorState error={loadError} onRetry={() => setAttempt((n) => n + 1)} />
    );
  }
  if (identities?.length === 0) {
    return <EmptyState title={t("signature.none")} />;
  }

  return (
    <div className="flex max-w-[620px] flex-col gap-4">
      <AccountSelect
        accounts={accounts}
        value={accountId}
        onChange={onAccount}
      />
      {(identities?.length ?? 0) > 1 && (
        <div className="flex flex-col gap-1.5">
          <span aria-hidden="true" className="text-[13px] font-medium">
            {t("signature.address")}
          </span>
          <Select
            value={identityId}
            items={identities?.map((i) => ({ value: i.id, label: i.email }))}
            onValueChange={(next) => {
              const identity = identities?.find((i) => i.id === next);
              if (identity) pick(identity);
            }}
          >
            <SelectTrigger
              aria-label={t("signature.address")}
              className="w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {identities?.map((identity) => (
                <SelectItem key={identity.id} value={identity.id}>
                  {identity.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {t("signature.label")}
        <TextArea
          rows={5}
          disabled={identities === undefined}
          value={text}
          maxLength={2000}
          onChange={(e) => {
            setText(e.target.value);
            setState("idle");
          }}
        />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">
          {t("signature.preview")}
        </span>
        <div className="whitespace-pre-line border-t pt-2">
          {text.trim() === "" ? (
            <span className="text-muted-foreground">
              {t("signature.empty_preview")}
            </span>
          ) : (
            `-- \n${text}`
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <IconAction
          action="save"
          variant="default"
          label={t("save")}
          type="button"
          onClick={() => void save()}
          disabled={!identityId}
        />
        <SaveStatus state={state} />
      </div>
    </div>
  );
};
