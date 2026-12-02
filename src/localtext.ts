import type { IDocumentWidget } from '@jupyterlab/docregistry';
import type { Contents } from '@jupyterlab/services';

import { isEligibleForLiveUpdate } from './eligibility';
import type { ILiveDocumentRegistry } from './tokens';

/**
 * JupyterLab normalizes text to LF in memory but restores its original line
 * endings on save. A hashless browser drive sends the serialized text, so keep
 * the line ending of the version each open document actually loaded.
 */
export class LocalTextFormats {
  constructor(
    private readonly contents: Pick<Contents.IManager, 'get'>,
    registry: ILiveDocumentRegistry
  ) {
    const track = (path: string) => {
      const widget = registry.get(path);
      if (!widget || !isEligibleForLiveUpdate(widget)) {
        return;
      }
      const context = widget.context;
      if (
        context.fileChanged.connect(this._loaded, this) &&
        context.contentsModel
      ) {
        this._loaded(context, context.contentsModel);
      }
    };
    registry.opened.connect((_, path) => track(path));
    for (const path of registry.widgets.keys()) {
      track(path);
    }
  }

  matches(
    widget: IDocumentWidget,
    content: string,
    lastModified?: string
  ): boolean {
    const context = widget.context;
    if (
      !isEligibleForLiveUpdate(widget) ||
      context.contentsModel?.format !== 'text'
    ) {
      return false;
    }
    if (lastModified) {
      this._saved.set(context, { lastModified, ending: lineEnding(content) });
    }
    if (context.model.dirty) {
      return false;
    }
    const text = context.model.toString();
    if (!text.includes('\n')) {
      return text === content;
    }
    const ending = this._endings.get(context);
    return ending !== undefined && text.replace(/\n/g, ending) === content;
  }

  private _loaded(
    context: IDocumentWidget['context'],
    model: Omit<Contents.IModel, 'content'>
  ): void {
    this._endings.delete(context);
    if (
      model.hash ||
      model.format !== 'text' ||
      !context.model.toString().includes('\n')
    ) {
      return;
    }
    const { path, last_modified } = model;
    const saved = this._saved.get(context);
    if (saved && saved.lastModified === last_modified) {
      this._endings.set(context, saved.ending);
      return;
    }
    void this.contents.get(path, { content: true, format: 'text' }).then(
      stored => {
        if (
          !context.isDisposed &&
          context.path === path &&
          last_modified &&
          stored.last_modified === last_modified &&
          context.contentsModel?.last_modified === last_modified &&
          typeof stored.content === 'string'
        ) {
          const ending = lineEnding(stored.content);
          if (
            stored.content.split(ending).join('\n') === context.model.toString()
          ) {
            this._endings.set(context, ending);
          }
        }
      },
      () => {
        /* Without a matching version, use the normal reload path. */
      }
    );
  }

  private _saved = new WeakMap<
    IDocumentWidget['context'],
    { lastModified: string; ending: string }
  >();
  private _endings = new WeakMap<IDocumentWidget['context'], string>();
}

function lineEnding(content: string): string {
  if (content.includes('\r\n')) {
    return '\r\n';
  }
  return content.includes('\r') ? '\r' : '\n';
}
