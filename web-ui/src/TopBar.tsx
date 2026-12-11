import { useQuery } from "@tanstack/react-query";
import { Link, useMatch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { chatsQuery, householdQuery } from "./api";
import { BackToChat } from "./BackToChat";
import { Icon } from "./Icon";
import logo from "./logo.svg";
import { StoresChatButton } from "./StoresChatButton";
import { useEscape } from "./useEscape";

/**
 * The bar at the top of every page: a new chat, the past ones, and the household.
 * The household page has a way back to the chat instead of the chat buttons.
 */
export function TopBar() {
  const household = useQuery(householdQuery).data?.household;
  const onHouseholdPage = !!useMatch({ from: "/_app/household", shouldThrow: false });
  return (
    <header className="top-bar">
      <img className="logo" src={logo} alt="" />
      <div className="chat-buttons">
        {onHouseholdPage ? (
          <BackToChat className="button primary back-to-chat" />
        ) : household?.stores.length === 0 ? (
          <StoresChatButton>Choose stores</StoresChatButton>
        ) : (
          <Link to="/" className="button primary icon" aria-label="New chat" title="New chat">
            <Icon>
              <path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" />
              <path d="M18.4 2.6a2 2 0 0 1 3 3L12.5 14.5 8.5 15.5l1-4z" />
            </Icon>
          </Link>
        )}
        {!onHouseholdPage && <ChatsMenu />}
      </div>
      {household && (
        <Link to="/household" className="button household-link">
          <span className="household-name">{household.name}</span>
        </Link>
      )}
    </header>
  );
}

function ChatsMenu() {
  const { data, error } = useQuery(chatsQuery);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);
  const close = () => setOpen(false);
  useEscape(open, close);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!menuRef.current?.contains(target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  if (data?.chats.length === 0) return null;
  return (
    <nav
      ref={menuRef}
      aria-label="Past chats"
      // Also notices a click in a live browser, which the page itself can't see.
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) close();
      }}
    >
      <button
        type="button"
        className="icon"
        aria-label="Past chats"
        title="Past chats"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3.5 2" />
        </Icon>
      </button>
      {open && (
        <div className="chats-menu" tabIndex={-1}>
          {error && <p role="alert">{error.message}</p>}
          {!data && !error && <p role="status">Loading…</p>}
          <ul>
            {data?.chats.map((chat) => (
              <li key={chat.id}>
                <Link to="/chat/$chatId" params={{ chatId: chat.id }} onClick={close}>
                  <span>{chat.title}</span>
                  <time dateTime={chat.updatedAt}>
                    {new Date(chat.updatedAt).toLocaleString([], {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  );
}
