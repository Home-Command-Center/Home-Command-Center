-- Who an event from a connected calendar is for, when an adult has chosen.
-- event_key is the provider's series, or the event itself when it stands alone.
CREATE TABLE calendar_event_people (
  calendar_id uuid NOT NULL REFERENCES connected_calendars(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  participants uuid[] NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(calendar_id,event_key)
);
