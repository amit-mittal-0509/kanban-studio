import { useState } from "react";

type Props = { name: string; avatarUrl: string | null };

export const UserAvatar = ({ name, avatarUrl }: Props) => {
  const [failed, setFailed] = useState(false);

  if (avatarUrl && !failed) {
    // A plain img: the static export has no image optimizer. No referrer, as Google photo
    // URLs can refuse requests that carry one.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-10 w-10 rounded-full object-cover" />;
  }
  return (
    <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--primary-blue)] text-sm font-semibold uppercase text-white">
      {name.trim().charAt(0) || "?"}
    </span>
  );
};
