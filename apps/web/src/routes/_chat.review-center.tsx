import { createFileRoute } from "@tanstack/react-router";

import { ReviewCenterPage } from "../workspace/ReviewCenterPage";

export const Route = createFileRoute("/_chat/review-center")({
  component: ReviewCenterPage,
});
