import { useRecordContext } from "ra-core";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import type { Company } from "../types";
import { localImageSrc } from "../misc/localImageSrc";
import { getCompanyInitials } from "./companyInitials";

const SIZE_CLASS = {
  20: "size-5 rounded-md text-[10px]",
  40: "size-10 rounded-xl text-sm",
  56: "size-14 rounded-2xl text-lg",
} as const;

export const CompanyAvatar = (props: {
  record?: Company;
  width?: 20 | 40 | 56;
  height?: 20 | 40 | 56;
}) => {
  const { width = 40 } = props;
  const record = useRecordContext<Company>(props);
  if (!record) return null;

  return (
    <Avatar className={cn("shrink-0", SIZE_CLASS[width])}>
      <AvatarImage
        src={localImageSrc(record.logo?.src)}
        alt={record.name}
        className="rounded-[inherit] object-contain"
      />
      <AvatarFallback
        className={cn(
          "rounded-[inherit] bg-brand-soft font-semibold text-brand-strong",
        )}
      >
        {getCompanyInitials(record.name)}
      </AvatarFallback>
    </Avatar>
  );
};
