import { useResourceContext, useCreatePath, useTranslate } from "ra-core";
import { useNavigate } from "react-router";
import { IconAction } from "./IconAction";

export const MobileBackButton = (props: { resource?: string; to?: string }) => {
  const resource = useResourceContext(props);
  const navigate = useNavigate();
  const translate = useTranslate();
  const createPath = useCreatePath();
  const { to } = props;
  const finalTo =
    to ??
    createPath({
      resource,
      type: "list",
    });

  return (
    <IconAction
      action="back"
      className="-ml-2"
      label={translate("ra.action.back")}
      onClick={(e) => {
        e.preventDefault();
        navigate(finalTo);
      }}
    />
  );
};
