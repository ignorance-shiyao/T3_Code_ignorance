import { createFileRoute, useLocation } from "@tanstack/react-router";

import { SpacesPage, type SpacesEntryContext } from "../workspace/SpacesPage";

declare module "@tanstack/react-router" {
  interface HistoryState {
    spacesEntryContext?: SpacesEntryContext;
  }
}

export const Route = createFileRoute("/_chat/spaces")({
  component: SpacesRoute,
});

function SpacesRoute() {
  const entryIndex = useLocation({ select: (location) => location.state.__TSR_index });
  const initialEntryContext = useLocation({ select: (location) => location.state.spacesEntryContext });
  const navigate = Route.useNavigate();
  return (
    <SpacesPage
      key={entryIndex}
      initialEntryContext={initialEntryContext}
      saveEntryContext={async (context) => {
        if (
          context.projectKey === initialEntryContext?.projectKey &&
          context.linkedSearch === initialEntryContext?.linkedSearch
        ) return;
        await navigate({
          to: "/spaces",
          search: true,
          hash: true,
          replace: true,
          resetScroll: false,
          hashScrollIntoView: false,
          state: (previous) => ({ ...previous, spacesEntryContext: context }),
        });
      }}
    />
  );
}
