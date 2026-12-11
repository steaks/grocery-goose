import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { chatsQuery } from "./api";
import { Icon } from "./Icon";

/** Opens the household's most recent chat, or a new one if there aren't any. */
export function BackToChat({ className = "button" }: { className?: string }) {
  const latest = useQuery(chatsQuery).data?.chats[0]; // They come newest first.
  const content = (
    <>
      <Icon size={18}>
        <path d="M19 12H5" />
        <path d="M11 6l-6 6 6 6" />
      </Icon>
      Back to chat
    </>
  );
  return latest ? (
    <Link to="/chat/$chatId" params={{ chatId: latest.id }} className={className}>
      {content}
    </Link>
  ) : (
    <Link to="/" className={className}>
      {content}
    </Link>
  );
}
