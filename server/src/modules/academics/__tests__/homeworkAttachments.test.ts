import { describe, expect, it } from 'vitest';
import { CreateHomeworkSchema, UpdateHomeworkSchema } from '../academics.schema.js';

const base = { classSectionId: 'c1', subjectId: 's1', title: 'Fractions', dueDate: '2027-01-05' };
const image = { name: 'sheet.jpg', url: 'https://example.com/sheet.jpg' };

describe('homework attachments', () => {
  it('keeps the images sent with new homework', () => {
    expect(CreateHomeworkSchema.parse({ ...base, attachments: [image] }).attachments).toEqual([image]);
  });

  it('defaults to no images', () => {
    expect(CreateHomeworkSchema.parse(base).attachments).toEqual([]);
  });

  it('leaves saved images alone when an update does not mention them', () => {
    expect(UpdateHomeworkSchema.parse({ title: 'New title' })).not.toHaveProperty('attachments');
  });

  it('lets an update remove every image', () => {
    expect(UpdateHomeworkSchema.parse({ attachments: [] }).attachments).toEqual([]);
  });

  it.each(['file:///phone/photo.jpg', 'blob:https://app/1', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'http://example.com/a.jpg'])(
    'rejects %s, which other people could not open safely',
    (url) => {
      expect(CreateHomeworkSchema.safeParse({ ...base, attachments: [{ name: 'a', url }] }).success).toBe(false);
    },
  );

  it('allows at most 10 images', () => {
    expect(CreateHomeworkSchema.safeParse({ ...base, attachments: Array(11).fill(image) }).success).toBe(false);
  });
});
