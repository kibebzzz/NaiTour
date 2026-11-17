import { z } from "zod";

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const sourceSchema = z
  .object({
    url: z.url({ protocol: /^https$/ }).max(2048),
    publisher: z.string().trim().min(1).max(160),
    verifiedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
      }),
    supportedFacts: z.array(z.string().trim().min(1).max(240)).min(1),
  })
  .strict();

const categorySchema = z
  .object({
    slug: slugSchema.max(120),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
  })
  .strict();

const contentSchema = z
  .object({
    slug: slugSchema,
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(10_000),
    locationName: z.string().trim().min(1).max(160).optional(),
    categorySlug: slugSchema.max(120),
    sources: z.array(sourceSchema).min(1),
  })
  .strict()
  .superRefine((content, context) => {
    const urls = new Set<string>();
    for (const source of content.sources) {
      if (urls.has(source.url)) {
        context.addIssue({
          code: "custom",
          path: ["sources"],
          message: "Source URLs must be unique per record.",
        });
      }
      urls.add(source.url);
    }
  });

const tourismContentSchema = z
  .object({
    categories: z.array(categorySchema).min(1),
    attractions: z.array(contentSchema).min(1),
    activities: z.array(contentSchema).min(1),
  })
  .strict()
  .superRefine((manifest, context) => {
    const categorySlugs = new Set<string>();
    manifest.categories.forEach((category, index) => {
      if (categorySlugs.has(category.slug)) {
        context.addIssue({
          code: "custom",
          path: ["categories", index, "slug"],
          message: "Category slugs must be unique in the manifest.",
        });
      }
      categorySlugs.add(category.slug);
    });

    for (const collection of ["attractions", "activities"] as const) {
      const contentSlugs = new Set<string>();
      manifest[collection].forEach((content, index) => {
        if (contentSlugs.has(content.slug)) {
          context.addIssue({
            code: "custom",
            path: [collection, index, "slug"],
            message: "Content slugs must be unique within their type.",
          });
        }
        contentSlugs.add(content.slug);
        if (!categorySlugs.has(content.categorySlug)) {
          context.addIssue({
            code: "custom",
            path: [collection, index, "categorySlug"],
            message: "Every content record must reference a category in the manifest.",
          });
        }
      });
    }
  });

export type TourismContentManifest = z.infer<typeof tourismContentSchema>;

export function parseTourismContentManifest(value: unknown): TourismContentManifest {
  return tourismContentSchema.parse(value);
}

const researchDate = "2026-11-17";

function source(
  url: string,
  publisher: string,
  supportedFacts: string[],
): TourismContentManifest["attractions"][number]["sources"][number] {
  return { url, publisher, verifiedAt: researchDate, supportedFacts };
}

const kwsPark = "https://kws.go.ke/park/nairobi-national-park/";
const kwsSafariWalk = "https://kws.go.ke/park/nairobi-safari-walk/";
const kwsOrphanage = "https://kws.go.ke/park/nairobi-animal-orphanage/";
const karenBlixen = "https://museums.or.ke/karen-blixen/";
const karura = "https://friendsofkarura.org/forest-activities/";
const arboretum = "https://nairobiarboretum.org/environmental-education/";
const giraffeCentre = "https://www.giraffecentre.org/faqs/";
const sheldrick = "https://www.sheldrickwildlifetrust.org/nursery-visit";

export const tourismContentManifest = parseTourismContentManifest({
  categories: [
    {
      slug: "wildlife-conservation",
      name: "Wildlife & Conservation",
      description: "Wildlife sites and conservation learning experiences.",
    },
    {
      slug: "parks-nature",
      name: "Parks & Nature",
      description: "Parks, forests and natural areas.",
    },
    {
      slug: "museums-heritage",
      name: "Museums & Heritage",
      description: "Museums and places interpreting Kenyan history and heritage.",
    },
    {
      slug: "art-architecture",
      name: "Art & Architecture",
      description: "Galleries, collections and notable architecture.",
    },
    {
      slug: "gardens-urban-nature",
      name: "Gardens & Urban Nature",
      description: "Urban gardens, arboreta and environmental learning.",
    },
    {
      slug: "outdoor-activities",
      name: "Outdoor Activities",
      description: "Outdoor experiences supported by their venue or operator.",
    },
    {
      slug: "guided-tours-learning",
      name: "Guided Tours & Learning",
      description: "Guided or educational experiences confirmed by their operator.",
    },
  ],
  attractions: [
    {
      slug: "nairobi-national-park",
      name: "Nairobi National Park",
      description:
        "Kenya Wildlife Service describes Nairobi National Park as a wildlife destination beside the capital, with game drives among its visitor activities.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(kwsPark, "Kenya Wildlife Service", [
          "attraction identity",
          "Nairobi location",
          "game drives are listed visitor activities",
        ]),
      ],
    },
    {
      slug: "nairobi-safari-walk",
      name: "Nairobi Safari Walk",
      description:
        "Kenya Wildlife Service lists Nairobi Safari Walk among its conservation and education hubs.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(kwsSafariWalk, "Kenya Wildlife Service", [
          "attraction identity",
          "Nairobi Safari Walk visitor information",
        ]),
      ],
    },
    {
      slug: "nairobi-animal-orphanage",
      name: "Nairobi Animal Orphanage",
      description:
        "A Kenya Wildlife Service conservation facility in Nairobi National Park for the care and rehabilitation of wildlife, with educational visits described by the operator.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(kwsOrphanage, "Kenya Wildlife Service", [
          "attraction identity",
          "location within Nairobi National Park",
          "wildlife care and education role",
        ]),
      ],
    },
    {
      slug: "nairobi-national-museum",
      name: "Nairobi National Museum",
      description:
        "The National Museums of Kenya describes the museum's galleries as covering Kenya's history, culture, art and natural heritage.",
      locationName: "Nairobi",
      categorySlug: "museums-heritage",
      sources: [
        source("https://museums.or.ke/nairobi-national-museum/", "National Museums of Kenya", [
          "attraction identity",
          "gallery themes and collections",
        ]),
      ],
    },
    {
      slug: "nairobi-gallery",
      name: "Nairobi Gallery",
      description:
        "A National Museums of Kenya gallery at the Kenyatta Avenue and Uhuru Highway roundabout, displaying the Murumbi collections and local artists' work.",
      locationName: "Nairobi",
      categorySlug: "art-architecture",
      sources: [
        source("https://museums.or.ke/nairobi-gallery/", "National Museums of Kenya", [
          "attraction identity",
          "Nairobi location",
          "Murumbi collections and local art",
        ]),
      ],
    },
    {
      slug: "karen-blixen-museum",
      name: "Karen Blixen Museum",
      description:
        "A National Museums of Kenya museum in Nairobi's Karen area interpreting Karen Blixen's former home, its history and related outdoor exhibits.",
      locationName: "Nairobi",
      categorySlug: "museums-heritage",
      sources: [
        source(karenBlixen, "National Museums of Kenya", [
          "attraction identity",
          "Nairobi location",
          "museum interpretation and outdoor exhibits",
        ]),
      ],
    },
    {
      slug: "nairobi-arboretum",
      name: "Nairobi Arboretum",
      description:
        "An urban arboretum in Nairobi with environmental education programmes about trees, forests and conservation.",
      locationName: "Nairobi",
      categorySlug: "gardens-urban-nature",
      sources: [
        source(arboretum, "The Nairobi Arboretum", [
          "attraction identity",
          "environmental education programme",
        ]),
      ],
    },
    {
      slug: "karura-forest",
      name: "Karura Forest",
      description:
        "A Nairobi forest recreation area whose operator lists walking, jogging, trail biking and birdwatching among visitor activities.",
      locationName: "Nairobi",
      categorySlug: "parks-nature",
      sources: [
        source(karura, "Friends of Karura Forest", [
          "attraction identity",
          "visitor activity list",
        ]),
      ],
    },
    {
      slug: "giraffe-centre",
      name: "Giraffe Centre",
      description:
        "The African Fund for Endangered Wildlife's Giraffe Centre in Lang'ata, Nairobi, offers visitors an opportunity to learn about giraffes and other wildlife.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(giraffeCentre, "African Fund for Endangered Wildlife - Giraffe Centre", [
          "attraction identity",
          "Lang'ata location",
          "visitor learning experience",
        ]),
      ],
    },
    {
      slug: "sheldrick-wildlife-trust-nairobi-nursery",
      name: "Sheldrick Wildlife Trust Nairobi Nursery",
      description:
        "The Sheldrick Wildlife Trust's Nairobi Nursery is inside Nairobi National Park. Public access requires an advance booking and a confirmed booking issued by the Trust.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(sheldrick, "Sheldrick Wildlife Trust", [
          "attraction identity",
          "location within Nairobi National Park",
          "advance booking and confirmed Trust booking required",
        ]),
      ],
    },
  ],
  activities: [
    {
      slug: "nairobi-national-park-game-drive",
      name: "Nairobi National Park Game Drive",
      description:
        "Kenya Wildlife Service lists game drives as a Nairobi National Park visitor activity. Check current park guidance and transport arrangements with KWS before visiting.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(kwsPark, "Kenya Wildlife Service", [
          "game drives listed as a park visitor activity",
          "operator is Kenya Wildlife Service",
        ]),
      ],
    },
    {
      slug: "nairobi-animal-orphanage-guided-education-visit",
      name: "Nairobi Animal Orphanage Guided Education Visit",
      description:
        "Kenya Wildlife Service describes guided visits and educational programmes at the Nairobi Animal Orphanage for the public and learning groups. Confirm current visitor arrangements with KWS.",
      locationName: "Nairobi",
      categorySlug: "guided-tours-learning",
      sources: [
        source(kwsOrphanage, "Kenya Wildlife Service", [
          "guided visits",
          "education programmes",
          "public and learning-group audiences",
        ]),
      ],
    },
    {
      slug: "nairobi-arboretum-self-guided-tree-walk",
      name: "Nairobi Arboretum Self-Guided Tree Walk",
      description:
        "The Arboretum's environmental education programme describes self-guided tree trails with interpretive information. Confirm current trail access with the operator.",
      locationName: "Nairobi",
      categorySlug: "gardens-urban-nature",
      sources: [
        source(arboretum, "The Nairobi Arboretum", [
          "self-guided tree trails",
          "interpretive tree information",
        ]),
      ],
    },
    {
      slug: "karura-forest-walking-jogging",
      name: "Karura Forest Walking or Jogging",
      description:
        "Friends of Karura Forest lists walking and jogging among activities visitors currently enjoy in the forest. Check the operator's current visitor guidance before setting out.",
      locationName: "Nairobi",
      categorySlug: "outdoor-activities",
      sources: [
        source(karura, "Friends of Karura Forest", [
          "walking listed among current visitor activities",
          "jogging listed among current visitor activities",
        ]),
      ],
    },
    {
      slug: "karura-forest-trail-biking",
      name: "Karura Forest Trail Biking",
      description:
        "Friends of Karura Forest lists trail biking among activities visitors currently enjoy in the forest. Check the operator's current visitor guidance before setting out.",
      locationName: "Nairobi",
      categorySlug: "outdoor-activities",
      sources: [
        source(karura, "Friends of Karura Forest", [
          "trail biking listed among current visitor activities",
        ]),
      ],
    },
    {
      slug: "karura-forest-birdwatching",
      name: "Karura Forest Birdwatching",
      description:
        "Friends of Karura Forest lists birdwatching among activities visitors currently enjoy in the forest. Check the operator's current visitor guidance before setting out.",
      locationName: "Nairobi",
      categorySlug: "outdoor-activities",
      sources: [
        source(karura, "Friends of Karura Forest", [
          "birdwatching listed among current visitor activities",
        ]),
      ],
    },
    {
      slug: "karen-blixen-museum-guided-tour",
      name: "Karen Blixen Museum Guided Tour",
      description:
        "The National Museums of Kenya states that guided tours are offered at the Karen Blixen Museum. Confirm current visitor arrangements with the museum.",
      locationName: "Nairobi",
      categorySlug: "guided-tours-learning",
      sources: [
        source(karenBlixen, "National Museums of Kenya", ["guided tours offered at the museum"]),
      ],
    },
    {
      slug: "giraffe-centre-conservation-learning-visit",
      name: "Giraffe Centre Conservation Learning Visit",
      description:
        "The Giraffe Centre's visitor information describes learning about giraffes and other wildlife during a visit. Confirm current visitor arrangements with the centre.",
      locationName: "Nairobi",
      categorySlug: "guided-tours-learning",
      sources: [
        source(giraffeCentre, "African Fund for Endangered Wildlife - Giraffe Centre", [
          "visitor learning about giraffes and other wildlife",
        ]),
      ],
    },
    {
      slug: "sheldrick-nairobi-nursery-prebooked-visit",
      name: "Sheldrick Nairobi Nursery Pre-Booked Public Visit",
      description:
        "The Sheldrick Wildlife Trust requires advance booking and a confirmed Trust-issued booking for its Nairobi Nursery public visit. Third-party booking claims are not accepted by the Trust.",
      locationName: "Nairobi",
      categorySlug: "wildlife-conservation",
      sources: [
        source(sheldrick, "Sheldrick Wildlife Trust", [
          "advance booking required",
          "confirmed Trust-issued booking required",
          "third-party booking confirmations are not accepted",
        ]),
      ],
    },
  ],
});
