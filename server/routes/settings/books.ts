import {
  preserveScriptoriumApiKey,
  resolveScriptoriumConfig,
  testScriptorium,
} from '@server/books/lib/scriptoriumSettings';
import {
  kavitaConfigured,
  resolveKavitaConfig,
  testKavita,
} from '@server/books/lib/kavitaSettings';
import { booksForceDisabled } from '@server/books/lib/switch';
import nabusSettingsRoutes from '@server/books/routes/nabusSettings';
import { startJobs } from '@server/job/schedule';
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

const scriptoriumSettingsSchema = z.object({
  url: z.string(),
  apiKey: z.string(),
});

const kavitaSettingsSchema = z.object({
  url: z.string(),
  apiKey: z.string(),
  libraryIds: z.array(z.number()),
});

const booksSettingsSchema = z.object({
  enabled: z.boolean(),
  scriptorium: scriptoriumSettingsSchema,
  nabus: z.array(nabusSettingsSchema),
  kavita: kavitaSettingsSchema,
  plexAudiobookLibraryIds: z.array(z.string()),
  jellyfinAudiobookLibraryIds: z.array(z.string()),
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

const booksSettingsResponse = (books: BooksSettings) => ({
  ...maskBooksSettings(books),
  forceDisabled: booksForceDisabled(),
});

const booksSettingsRoutes = Router();

booksSettingsRoutes.use('/nabus', nabusSettingsRoutes);

booksSettingsRoutes.get(
  '/',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  (_req, res) => {
    const books = getSettings().books;

    res.status(200).json(booksSettingsResponse(books));
  }
);

booksSettingsRoutes.post(
  '/test-scriptorium',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  async (req, res) => {
    const result = z
      .object({ scriptorium: scriptoriumSettingsSchema.partial().optional() })
      .safeParse(req.body ?? {});

    if (!result.success) {
      return res.status(400).json({
        ok: false,
        error: 'A valid scriptorium URL and API key are required.',
      });
    }

    const settings = getSettings();
    return res
      .status(200)
      .json(
        await testScriptorium(
          resolveScriptoriumConfig(
            result.data.scriptorium,
            settings.books.scriptorium
          )
        )
      );
  }
);

booksSettingsRoutes.post(
  '/test-kavita',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  async (req, res) => {
    const result = z
      .object({
        kavita: kavitaSettingsSchema
          .pick({ url: true, apiKey: true })
          .partial()
          .optional(),
      })
      .safeParse(req.body ?? {});

    if (!result.success) {
      return res.status(400).json({
        ok: false,
        error: 'A valid Kavita URL and API key are required.',
      });
    }

    const settings = getSettings();
    return res
      .status(200)
      .json(
        await testKavita(
          resolveKavitaConfig(result.data.kavita, settings.books.kavita)
        )
      );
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
        apiKey: preserveScriptoriumApiKey(
          bodyResult.data.scriptorium.apiKey,
          currentBooks.scriptorium.apiKey
        ),
      },
      nabus: bodyResult.data.nabus.map((nabus) => ({
        ...nabus,
        apiKey:
          nabus.apiKey === API_KEY_PLACEHOLDER
            ? (currentBooks.nabus.find((current) => current.id === nabus.id)
                ?.apiKey ?? '')
            : nabus.apiKey,
      })),
      kavita: {
        ...bodyResult.data.kavita,
        apiKey:
          bodyResult.data.kavita.apiKey === API_KEY_PLACEHOLDER
            ? currentBooks.kavita.apiKey
            : bodyResult.data.kavita.apiKey,
      },
    };

    if (!currentBooks.enabled && updatedBooks.enabled) {
      const test = await testScriptorium(
        resolveScriptoriumConfig(updatedBooks.scriptorium)
      );

      if (!test.ok) {
        return next({
          status: 400,
          message:
            'Books cannot be enabled until the scriptorium connection test succeeds.',
        });
      }
    }

    const wasEnabled = currentBooks.enabled;
    const kavitaWasConfigured = kavitaConfigured(currentBooks.kavita);
    settings.books = updatedBooks;
    settings.books.defaultQuota = updatedBooks.defaultQuota;
    await settings.save();

    // Kavita jobs are registered only when books are on and Kavita is configured.
    if (
      wasEnabled !== updatedBooks.enabled ||
      kavitaWasConfigured !== kavitaConfigured(updatedBooks.kavita)
    ) {
      startJobs();
    }

    return res.status(200).json(booksSettingsResponse(settings.books));
  }
);

export default booksSettingsRoutes;
