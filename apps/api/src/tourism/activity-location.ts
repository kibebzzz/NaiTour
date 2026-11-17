type ActivityLocation = {
  locationName: string | null;
  meetingPoint: string | null;
  attraction: {
    id: string;
    slug: string;
    name: string;
    locationName: string | null;
    address: string | null;
    visitorAccessInformation: string | null;
    status: string;
    category: { isActive: boolean };
  } | null;
};

export function withEffectiveActivityLocation<T extends ActivityLocation>(activity: T) {
  const { attraction, ...activityFields } = activity;
  const publicAttraction =
    attraction?.status === "PUBLISHED" && attraction.category.isActive ? attraction : null;
  return {
    ...activityFields,
    locationName: activity.locationName ?? publicAttraction?.locationName ?? null,
    address: publicAttraction?.address ?? null,
    visitorAccessInformation: publicAttraction?.visitorAccessInformation ?? null,
    venue: publicAttraction
      ? {
          id: publicAttraction.id,
          slug: publicAttraction.slug,
          name: publicAttraction.name,
        }
      : null,
  };
}
