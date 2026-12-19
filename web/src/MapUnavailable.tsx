import { useEffect, useRef, useState } from "preact/hooks";
import { FeedbackForm } from "./Feedback";
import {
  getWebGLBlockReason,
  shouldRetryMap,
  type MapFailure,
} from "./GraphicsDiagnostics";
import { formatMapFailureMessage } from "./MapFailureMessage";

const RETRY_INTERVAL_MS = 1000;

// Chromium expires entries after two minutes but doesn't expose their age.
// Estimate from detection and keep probing independently of the countdown.
// https://chromium.googlesource.com/chromium/src/+/8f5d36bc16f57115aeeff34baf4ad6aa964d509c/content/browser/gpu/gpu_data_manager_impl_private.cc#1600
const ESTIMATED_WAIT_SECONDS = 120;

function RecoveryEstimate() {
  const [seconds, setSeconds] = useState(ESTIMATED_WAIT_SECONDS);
  useEffect(() => {
    const deadline = Date.now() + ESTIMATED_WAIT_SECONDS * 1000;
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") {
        return;
      }
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining > 0) {
        timer = window.setTimeout(update, 1000);
      }
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  if (!seconds) {
    return (
      <p>
        Čekanje traje dulje od očekivanog. I dalje pokušavamo prikazati kartu.
      </p>
    );
  }
  return (
    <p>
      Procijenjeno vrijeme čekanja:{" "}
      <strong className="recovery-countdown">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </strong>
    </p>
  );
}

export function MapUnavailable({
  failure,
  onRetry,
}: {
  failure: MapFailure;
  onRetry: () => void;
}) {
  const blockReason = getWebGLBlockReason(failure);
  const report = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = report.current;
    if (blockReason !== "temporary" || !details) {
      return;
    }

    // Never dismiss the form while someone is writing or submitting a report.
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible" || details.open) {
        return;
      }
      if (shouldRetryMap()) {
        onRetry();
      } else {
        timer = window.setTimeout(check, RETRY_INTERVAL_MS);
      }
    };
    timer = window.setTimeout(check, RETRY_INTERVAL_MS);
    document.addEventListener("visibilitychange", check);
    details.addEventListener("toggle", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      details.removeEventListener("toggle", check);
    };
  }, [blockReason, onRetry]);

  const form = (
    <FeedbackForm
      initialMessage={formatMapFailureMessage(failure)}
      title="Prijava greške s tehničkim podacima"
      kind="map-error"
    />
  );

  return (
    <main className="map-unavailable">
      <div>
        {blockReason === "temporary" ? (
          <>
            <h1>Karta se trenutačno ne može prikazati</h1>
            <p>
              Preglednik je zbog greške u svojem grafičkom sustavu privremeno
              isključio funkciju potrebnu za prikaz karte.
            </p>
            <RecoveryEstimate />
            <p>
              Karta će se prikazati automatski čim to bude moguće. Ako ne želite
              čekati, probajte ponovno pokrenuti preglednik.
            </p>
            <details ref={report}>
              <summary>Prijavi grešku</summary>
              <p>Zatvorite obrazac za nastavak automatskih pokušaja.</p>
              {form}
            </details>
          </>
        ) : blockReason === "disabled" ? (
          <>
            <h1>Karta se ne može prikazati</h1>
            <p>
              U pregledniku je isključen WebGL, grafička funkcija potrebna za
              prikaz karte. Pokušajte otvoriti kartu u drugom pregledniku.
            </p>
            <details>
              <summary>Tehnički podaci i prijava greške</summary>
              {form}
            </details>
          </>
        ) : (
          <>
            <h1>zet.skoljka.org - položaji ZET tramvaja i autobusa uživo</h1>
            <p>
              Došlo je do greške. Molimo pošaljite prijavu putem obrasca ispod,
              a zatim osvježite stranicu.
            </p>
            {form}
          </>
        )}
      </div>
    </main>
  );
}
