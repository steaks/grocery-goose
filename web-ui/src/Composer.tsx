import { type ReactNode, useState } from "react";
import { discardFile, fileUrl, type StoredFile } from "./api";
import { Icon } from "./Icon";
import { upload } from "./upload";

const MAX_FILES = 10;

export function Composer({
  disabled,
  placeholder,
  onSend,
  onStop,
  children,
}: {
  placeholder: string;
  disabled: boolean;
  onSend: (text: string, fileIds: string[]) => Promise<void>;
  /** Given while there is something to stop. */
  onStop?: () => void;
  /** Shown above the box, and stays in view with it. */
  children?: ReactNode;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const canSend =
    !disabled && !sending && uploading === 0 && (text.trim() !== "" || files.length > 0);

  async function send() {
    if (!canSend) return;
    setSending(true);
    setProblem(null);
    try {
      await onSend(text, files.map((file) => file.id));
      setText("");
      setFiles([]);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  }

  async function add(chosen: File[]) {
    setProblem(null);
    const room = MAX_FILES - files.length - uploading;
    if (chosen.length > room) setProblem(`You can send up to ${MAX_FILES} files at a time.`);
    await Promise.all(
      chosen.slice(0, Math.max(0, room)).map(async (file) => {
        setUploading((count) => count + 1);
        try {
          const stored = await upload(file);
          setFiles((previous) => [...previous, stored]);
        } catch (error) {
          setProblem(error instanceof Error ? error.message : String(error));
        } finally {
          setUploading((count) => count - 1);
        }
      }),
    );
  }

  function remove(file: StoredFile) {
    setFiles((previous) => previous.filter(({ id }) => id !== file.id));
    discardFile(file.id).catch(() => {}); // Only leaves an unused file behind.
  }

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void add([...event.dataTransfer.files]);
      }}
    >
      {children}
      <div className="composer-box">
        {files.length > 0 && (
          <div className="files">
            {files.map((file) => (
              <figure key={file.id}>
                {file.type.startsWith("image/") ? (
                  <img src={fileUrl(file.id)} alt={file.name} />
                ) : (
                  <span>{file.name}</span>
                )}
                <button
                  type="button"
                  disabled={sending}
                  aria-label={`Remove ${file.name}`}
                  onClick={() => remove(file)}
                >
                  Remove
                </button>
              </figure>
            ))}
          </div>
        )}
        {uploading > 0 && <p role="status">Uploading…</p>}
        {problem && <p role="alert">{problem}</p>}

        <label htmlFor="message" className="visually-hidden">Message</label>
        <textarea
          id="message"
          rows={2}
          value={text}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send();
          }}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            if (pasted.length === 0) return;
            event.preventDefault();
            void add(pasted);
          }}
        />
        <div className="actions">
          <label className="button icon add-files" title="Attach files">
            <Icon>
              <path d="M21 11.5l-8.8 8.8a5.5 5.5 0 0 1-7.8-7.8l8.8-8.8a3.7 3.7 0 0 1 5.2 5.2l-8.8 8.8a1.8 1.8 0 0 1-2.6-2.6l8.1-8.1" />
            </Icon>
            <input
              className="visually-hidden"
              aria-label="Attach files"
              type="file"
              multiple
              onChange={(event) => {
                void add([...(event.target.files ?? [])]);
                event.target.value = ""; // So the same file can be picked again.
              }}
            />
          </label>
          {onStop ? (
            <button
              type="button"
              className="primary icon"
              aria-label="Stop"
              title="Stop"
              // It takes the place of Send, where a double click mustn't stop what was just sent.
              onClick={({ detail }) => detail < 2 && onStop()}
            >
              <Icon>
                <rect x="7" y="7" width="10" height="10" rx="1" fill="currentcolor" />
              </Icon>
            </button>
          ) : (
            <button
              type="submit"
              className="primary icon"
              aria-label="Send"
              title="Send"
              disabled={!canSend}
            >
              <Icon>
                <path d="M12 19.5v-15M5.5 11L12 4.5 18.5 11" />
              </Icon>
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
