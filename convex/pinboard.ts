import { ConvexError, v } from 'convex/values';

import { mutation, query } from './_generated/server';
import { requireAuthUserId, requireFlatMembership } from './model/auth';

const pinboardCategoryValidator = v.union(
  v.literal('wifi'),
  v.literal('trash'),
  v.literal('contact'),
  v.literal('info'),
  v.literal('note'),
);

const pinboardNoteValidator = v.object({
  id: v.id('pinboardNotes'),
  flatId: v.id('flats'),
  title: v.string(),
  body: v.string(),
  category: pinboardCategoryValidator,
  isPinned: v.boolean(),
  createdBy: v.id('users'),
  updatedAt: v.number(),
  createdAt: v.number(),
});

function validateNoteFields(title: string, body: string) {
  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  if (trimmedTitle.length === 0 || trimmedTitle.length > 80) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Title must be between 1 and 80 characters.',
    });
  }
  if (trimmedBody.length === 0 || trimmedBody.length > 1200) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Content must be between 1 and 1200 characters.',
    });
  }
  return { trimmedTitle, trimmedBody };
}

export const listNotes = query({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.array(pinboardNoteValidator),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);

    const notes = await ctx.db
      .query('pinboardNotes')
      .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
      .collect();

    notes.sort((a, b) => {
      if (a.isPinned !== b.isPinned) {
        return a.isPinned ? -1 : 1;
      }
      return b.updatedAt - a.updatedAt;
    });

    return notes.map((note) => ({
      id: note._id,
      flatId: note.flatId,
      title: note.title,
      body: note.body,
      category: note.category,
      isPinned: note.isPinned,
      createdBy: note.createdBy,
      updatedAt: note.updatedAt,
      createdAt: note.createdAt,
    }));
  },
});

export const createNote = mutation({
  args: {
    flatId: v.id('flats'),
    title: v.string(),
    body: v.string(),
    category: pinboardCategoryValidator,
    isPinned: v.optional(v.boolean()),
  },
  returns: v.object({
    noteId: v.id('pinboardNotes'),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);
    const { trimmedTitle, trimmedBody } = validateNoteFields(args.title, args.body);
    const now = Date.now();

    const noteId = await ctx.db.insert('pinboardNotes', {
      flatId: args.flatId,
      title: trimmedTitle,
      body: trimmedBody,
      category: args.category,
      isPinned: args.isPinned ?? false,
      createdBy: userId,
      updatedAt: now,
      createdAt: now,
    });

    return { noteId };
  },
});

export const updateNote = mutation({
  args: {
    noteId: v.id('pinboardNotes'),
    title: v.string(),
    body: v.string(),
    category: pinboardCategoryValidator,
    isPinned: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const note = await ctx.db.get('pinboardNotes', args.noteId);
    if (note === null) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Note not found.' });
    }
    await requireFlatMembership(ctx, note.flatId);

    const { trimmedTitle, trimmedBody } = validateNoteFields(args.title, args.body);
    await ctx.db.patch('pinboardNotes', note._id, {
      title: trimmedTitle,
      body: trimmedBody,
      category: args.category,
      isPinned: args.isPinned,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const togglePin = mutation({
  args: {
    noteId: v.id('pinboardNotes'),
    isPinned: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const note = await ctx.db.get('pinboardNotes', args.noteId);
    if (note === null) {
      return null;
    }
    await requireFlatMembership(ctx, note.flatId);
    await ctx.db.patch('pinboardNotes', note._id, {
      isPinned: args.isPinned,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const removeNote = mutation({
  args: {
    noteId: v.id('pinboardNotes'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const note = await ctx.db.get('pinboardNotes', args.noteId);
    if (note === null) {
      return null;
    }
    await requireFlatMembership(ctx, note.flatId);
    await ctx.db.delete('pinboardNotes', note._id);
    return null;
  },
});
