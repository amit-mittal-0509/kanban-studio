import clsx from "clsx";
import { useState } from "react";

type Props = { name: string; avatarUrl: string | null; size?: "sm" | "md" };

const sizes = { sm: "h-7 w-7 text-xs", md: "h-10 w-10 text-sm" };

export const UserAvatar = ({ name, avatarUrl, size = "md" }: Props) => {
  const [failed, setFailed] = useState(false);

  if (avatarUrl && !failed) {
    // A plain img: the static export has no image optimizer. No referrer, as Google photo
    // URLs can refuse requests that carry one.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={clsx("rounded-full object-cover", sizes[size])} />;
  }
  return (
    <span aria-hidden="true" className={clsx("flex items-center justify-center rounded-full bg-[var(--primary-blue)] font-semibold uppercase text-white", sizes[size])}>
      {name.trim().charAt(0) || "?"}
    </span>
  );
};
