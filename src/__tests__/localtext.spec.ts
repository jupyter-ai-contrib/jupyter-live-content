import type { IDocumentWidget } from '@jupyterlab/docregistry';
import type { Contents } from '@jupyterlab/services';
import { Signal } from '@lumino/signaling';

import { LocalTextFormats } from '../localtext';
import type { ILiveDocumentRegistry } from '../tokens';

jest.mock('../eligibility', () => ({ isEligibleForLiveUpdate: () => true }));

function document(get: jest.Mock) {
  const metadata = {
    path: 'note.md',
    last_modified: 'initial',
    format: 'text'
  };
  const context = {
    path: metadata.path,
    contentsModel: metadata,
    model: { dirty: false, toString: () => 'one\ntwo\n' }
  };
  const changed = new Signal<typeof context, typeof metadata>(context);
  const widget = {
    context: Object.assign(context, { fileChanged: changed })
  } as unknown as IDocumentWidget;
  const widgets = new Map([[metadata.path, widget]]);
  const registry = {
    widgets,
    get: (path: string) => widgets.get(path),
    opened: new Signal<object, string>({})
  } as unknown as ILiveDocumentRegistry;
  const formats = new LocalTextFormats({ get }, registry);
  return { formats, widget, context, changed, metadata };
}

describe('serialized text from a browser drive', () => {
  it.each(['\r\n', '\r', '\n'])(
    'recognizes an unchanged %j save',
    async ending => {
      const raw = ['one', 'two', ''].join(ending);
      const get = jest
        .fn()
        .mockResolvedValue({ content: raw, last_modified: 'initial' });
      const { formats, widget, context, changed, metadata } = document(get);
      await Promise.resolve();
      expect(formats.matches(widget, raw, 'own')).toBe(true);
      const next = ending === '\n' ? '\r\n' : '\n';
      const converted = ['one', 'two', ''].join(next);
      expect(formats.matches(widget, converted, 'external')).toBe(false);
      context.contentsModel = { ...metadata, last_modified: 'external' };
      changed.emit(context.contentsModel);
      expect(formats.matches(widget, converted)).toBe(true);
      expect(formats.matches(widget, raw)).toBe(false);
      expect(formats.matches(widget, 'different')).toBe(false);
      expect(get).toHaveBeenCalledTimes(1);
    }
  );

  it('discards a late read when the document has loaded another version', async () => {
    let finish!: (model: Partial<Contents.IModel>) => void;
    const get = jest.fn().mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const { formats, widget, context, changed, metadata } = document(get);
    context.model.dirty = true;
    expect(formats.matches(widget, 'one\ntwo\n', 'latest')).toBe(false);
    context.model.dirty = false;
    context.contentsModel = { ...metadata, last_modified: 'latest' };
    changed.emit(context.contentsModel);
    finish({ content: 'one\r\ntwo\r\n', last_modified: 'initial' });
    await Promise.resolve();
    expect(formats.matches(widget, 'one\ntwo\n')).toBe(true);
    expect(formats.matches(widget, 'one\r\ntwo\r\n')).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('checks the loaded text as well as the revision', async () => {
    const get = jest.fn().mockResolvedValue({
      content: 'different\r\n',
      last_modified: 'initial'
    });
    const { formats, widget } = document(get);
    await Promise.resolve();
    expect(formats.matches(widget, 'one\r\ntwo\r\n')).toBe(false);
  });

  it('falls back when the drive cannot supply the initial version', async () => {
    const { formats, widget } = document(
      jest.fn().mockRejectedValue(new Error('unavailable'))
    );
    await Promise.resolve();
    expect(formats.matches(widget, 'one\ntwo\n')).toBe(false);
  });
});
