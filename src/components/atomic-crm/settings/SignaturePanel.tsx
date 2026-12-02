import { useEffect, useState } from "react";

import { EmptyState } from "@/components/ui/empty-state";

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

  useEffect(() => {
    let live = true;
    setIdentities(undefined);
    api
      .identities(accountId)
      .then((list) => {
        if (!live) return;
        setIdentities(list);
        setIdentityId(list[0]?.id ?? "");
        setText(htmlToPlain(list[0]?.signatureHtml ?? ""));
        setState("idle");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [api, accountId]);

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

  if (identities?.length === 0) {
    return <EmptyState>{t("signature.none")}</EmptyState>;
  }

  return (
    <div className="flex max-w-[620px] flex-col gap-4">
      <AccountSelect
        accounts={accounts}
        value={accountId}
        onChange={onAccount}
      />
      {(identities?.length ?? 0) > 1 && (
        <fieldset className="flex flex-col">
          <legend className="text-[13px] font-semibold">
            {t("signature.address")}
          </legend>
          {identities?.map((identity) => (
            <label
              key={identity.id}
              className="flex min-h-11 cursor-pointer items-center gap-2.5"
            >
              <input
                type="radio"
                name="signature-identity"
                className="size-5 shrink-0 accent-primary"
                checked={identity.id === identityId}
                onChange={() => pick(identity)}
              />
              <span className="font-mono text-[12.5px]">{identity.email}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {t("signature.label")}
        <TextArea
          rows={5}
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
