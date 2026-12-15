import { FeedbackForm } from "./Feedback";
import type { MapFailure } from "./GraphicsDiagnostics";
import { formatMapFailureMessage } from "./MapFailureMessage";

export function MapUnavailable({ failure }: { failure: MapFailure }) {
  const message = formatMapFailureMessage(failure);

  return (
    <main className="map-unavailable">
      <div>
        <h1>zet.skoljka.org - položaji ZET tramvaja i autobusa uživo</h1>
        <p>
          Došlo je do greške. Molimo pošaljite prijavu putem obrasca ispod, a
          zatim osvježite stranicu.
        </p>
        <FeedbackForm
          initialMessage={message}
          title="Prijava greške s tehničkim podacima"
          kind="map-error"
        />
      </div>
    </main>
  );
}
