import { useState } from "preact/hooks";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_PREFILLED_LENGTH,
  MAX_REPORT_LENGTH,
} from "./MapFailureMessage";
import { getHttpUrl } from "./url";
import "./Feedback.css";

type FeedbackKind = "feedback" | "map-error";

export function FeedbackForm({
  initialMessage = "",
  title = "Povratna informacija",
  kind = "feedback",
}: {
  initialMessage?: string;
  title?: string;
  kind?: FeedbackKind;
}) {
  const isMapError = kind === "map-error";
  const maxMessageLength = isMapError
    ? MAX_REPORT_LENGTH
    : MAX_DESCRIPTION_LENGTH;
  const [description, setDescription] = useState("");
  const [message, setMessage] = useState(initialMessage);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const text = [description.trim(), message.trim()]
    .filter(Boolean)
    .join("\n\n");
  const canSubmit =
    text.length > 0 && text.length <= maxMessageLength && !submitting;
  const handleSubmit = async () => {
    if (!canSubmit) return;

    setSubmitting(true);
    setStatus(null);

    const body: { message: string; email?: string; kind: FeedbackKind } = {
      message: text,
      kind,
    };
    if (email.trim()) {
      body.email = email.trim();
    }

    try {
      const response = await fetch(getHttpUrl("api/feedback"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();

      if (response.ok) {
        setStatus({
          type: "success",
          text: data.message || "Hvala na poruci!",
        });
        setMessage("");
        setDescription("");
        setEmail("");
      } else {
        setStatus({
          type: "error",
          text: data.error || "Greška pri slanju.",
        });
      }
    } catch {
      setStatus({ type: "error", text: "Greška pri slanju." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="feedback-form">
      <h4>{title}</h4>
      {status && (
        <div className={`feedback-status feedback-status-${status.type}`}>
          {status.text}
        </div>
      )}
      {isMapError && (
        <label className="feedback-description">
          Što se dogodilo i što ste pokušali? (neobavezno)
          <textarea
            className="feedback-textarea"
            placeholder="Je li karta prije radila? Što ste radili neposredno prije greške?"
            value={description}
            onInput={(e) => setDescription(e.currentTarget.value)}
            maxLength={MAX_DESCRIPTION_LENGTH}
            disabled={submitting}
          />
        </label>
      )}
      <textarea
        className="feedback-textarea"
        aria-label="Poruka"
        placeholder={isMapError ? "Tehnički podaci" : "Vaša poruka..."}
        value={message}
        onInput={(e) => setMessage(e.currentTarget.value)}
        maxLength={isMapError ? MAX_PREFILLED_LENGTH : maxMessageLength}
        disabled={submitting}
      />
      <input
        className="feedback-email"
        type="email"
        aria-label="E-mail (da Vam se po potrebi mogu javiti)"
        placeholder="E-mail (da Vam se po potrebi mogu javiti)"
        value={email}
        onInput={(e) => setEmail(e.currentTarget.value)}
        maxLength={100}
        disabled={submitting}
      />
      <div className="feedback-footer">
        <span className="feedback-char-count">
          {isMapError ? `Opis ${description.length}` : message.length}/
          {MAX_DESCRIPTION_LENGTH}
        </span>
        <button
          className="feedback-submit"
          onClick={handleSubmit}
          disabled={!canSubmit}
        >
          {submitting ? "Slanje..." : "Pošalji"}
        </button>
      </div>
    </div>
  );
}
