import { booksForceDisabled } from '@server/books/lib/switch';
import { Permission } from '@server/lib/permissions';
import type { BooksSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import { isAuthenticated } from '@server/middleware/auth';
import { Router } from 'express';
import { z } from 'zod';

const API_KEY_PLACEHOLDER = '********';

const nabusSettingsSchema = z.object({
  id: z.number(),
  name: z.string(),
  hostname: z.string(),
  port: z.number(),
  useSsl: z.boolean(),
  baseUrl: z.string().optional(),
  apiKey: z.string(),
  isDefault: z.boolean(),
  syncEnabled: z.boolean(),
  audiobookProfileId: z.number(),
  audiobookRootFolder: z.string(),
  ebookProfileId: z.number(),
  ebookRootFolder: z.string(),
});

const booksSettingsSchema = z.object({
  enabled: z.boolean(),
  scriptorium: z.object({
    url: z.string(),
    apiKey: z.string(),
  }),
  nabus: z.array(nabusSettingsSchema),
  kavita: z.object({
    url: z.string(),
    apiKey: z.string(),
    libraryIds: z.array(z.number()),
  }),
  plexAudiobookLibraryIds: z.array(z.string()),
  defaultQuota: z.object({
    quotaLimit: z.number().optional(),
    quotaDays: z.number().optional(),
  }),
  defaultPermissionsExt: z.number(),
  bulkGrantDone: z.boolean(),
});

const maskApiKey = (apiKey: string): string =>
  apiKey ? API_KEY_PLACEHOLDER : apiKey;

const maskBooksSettings = (books: BooksSettings): BooksSettings => ({
  ...books,
  scriptorium: {
    ...books.scriptorium,
    apiKey: maskApiKey(books.scriptorium.apiKey),
  },
  nabus: books.nabus.map((nabus) => ({
    ...nabus,
    apiKey: maskApiKey(nabus.apiKey),
  })),
  kavita: {
    ...books.kavita,
    apiKey: maskApiKey(books.kavita.apiKey),
  },
});

const preserveApiKey = (apiKey: string, currentApiKey: string): string =>
  apiKey === API_KEY_PLACEHOLDER ? currentApiKey : apiKey;

const booksSettingsResponse = (books: BooksSettings) => ({
  ...maskBooksSettings(books),
  forceDisabled: booksForceDisabled(),
});

const booksSettingsRoutes = Router();

booksSettingsRoutes.get(
  '/',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  (_req, res) => {
    const books = getSettings().books;

    res.status(200).json(booksSettingsResponse(books));
  }
);

booksSettingsRoutes.post(
  '/',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  async (req, res, next) => {
    const bodyResult = booksSettingsSchema.safeParse(req.body);

    if (!bodyResult.success) {
      return next({ status: 400, message: 'Invalid books settings.' });
    }

    const settings = getSettings();
    const currentBooks = settings.books;
    const updatedBooks: BooksSettings = {
      ...bodyResult.data,
      bulkGrantDone: currentBooks.bulkGrantDone,
      scriptorium: {
        ...bodyResult.data.scriptorium,
        apiKey: preserveApiKey(
          bodyResult.data.scriptorium.apiKey,
          currentBooks.scriptorium.apiKey
        ),
      },
      nabus: bodyResult.data.nabus.map((nabus) => ({
        ...nabus,
        apiKey: preserveApiKey(
          nabus.apiKey,
          currentBooks.nabus.find((current) => current.id === nabus.id)
            ?.apiKey ?? ''
        ),
      })),
      kavita: {
        ...bodyResult.data.kavita,
        apiKey: preserveApiKey(
          bodyResult.data.kavita.apiKey,
          currentBooks.kavita.apiKey
        ),
      },
    };

    settings.books = updatedBooks;
    settings.books.defaultQuota = updatedBooks.defaultQuota;
    await settings.save();

    return res.status(200).json(booksSettingsResponse(settings.books));
  }
);

export default booksSettingsRoutes;
