import { PageConfig } from '@jupyterlab/coreutils';
import { Contents, ServerConnection } from '@jupyterlab/services';
import { Signal } from '@lumino/signaling';

import { LiveContentConnector } from '../connector';

function contentsDrive() {
  const changes = new Signal<Contents.IManager, Contents.IChangedArgs>(
    {} as Contents.IManager
  );
  const contents = { fileChanged: changes };
  const socket = jest.fn();
  const settings = {
    wsUrl: 'ws://localhost/',
    WebSocket: socket
  } as unknown as ServerConnection.ISettings;
  return { changes, contents, settings, socket };
}

describe('in-browser contents updates', () => {
  it('forwards saved paths without opening a server connection', async () => {
    const { changes, contents, settings, socket } = contentsDrive();
    const connector = new LiveContentConnector(settings, contents);
    await connector.ready;
    const updates = jest.fn();
    connector.messageReceived.connect(updates);
    connector.sendMessage({ type: 'client_opened', path: 'notes.md' });
    changes.emit({
      type: 'delete',
      oldValue: { path: 'old.md' },
      newValue: null
    });
    const saved: Contents.IChangedArgs = {
      type: 'save',
      oldValue: null,
      newValue: {
        path: 'notes.md',
        format: 'text',
        content: '',
        hash: 'empty',
        last_modified: 'revision'
      }
    };
    changes.emit(saved);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenCalledWith(connector, {
      type: 'server_update',
      path: 'notes.md',
      content: '',
      hash: 'empty',
      lastModified: 'revision'
    });
    connector.dispose();
    changes.emit(saved);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(socket).not.toHaveBeenCalled();
  });

  it('keeps the raw-text comparison specific to text saves', () => {
    const { changes, contents, settings } = contentsDrive();
    const connector = new LiveContentConnector(settings, contents);
    const updates = jest.fn();
    connector.messageReceived.connect(updates);
    changes.emit({
      type: 'save',
      oldValue: null,
      newValue: { path: 'notes.md', format: 'base64', content: 'YWJj' }
    });
    expect(updates).toHaveBeenCalledWith(connector, {
      type: 'server_update',
      path: 'notes.md',
      hash: undefined,
      content: undefined,
      lastModified: undefined
    });
    connector.dispose();
  });

  it('honors the disabled setting for an in-browser drive', async () => {
    const { changes, contents, settings, socket } = contentsDrive();
    const old = PageConfig.getOption('liveContentServerDisabled');
    PageConfig.setOption('liveContentServerDisabled', 'true');
    try {
      const connector = new LiveContentConnector(settings, contents);
      await connector.ready;
      const updates = jest.fn();
      connector.messageReceived.connect(updates);
      changes.emit({
        type: 'save',
        oldValue: null,
        newValue: { path: 'notes.md' }
      });
      expect(updates).not.toHaveBeenCalled();
      expect(socket).not.toHaveBeenCalled();
      connector.dispose();
    } finally {
      PageConfig.setOption('liveContentServerDisabled', old);
    }
  });
});
