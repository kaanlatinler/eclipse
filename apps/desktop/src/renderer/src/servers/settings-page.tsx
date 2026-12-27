import { confirmPasswordSchema, type Server, updateServerSchema } from '@eclipse/shared';
import { Button } from '../components/button.js';
import { Cancel, Confirm } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { useForm } from '../lib/use-form.js';
import { Report } from '../moderation/report.js';
import { PictureField } from '../components/picture-field.js';
import { NotifyAbout } from '../social/notify-about.js';
import { change, serverPath } from './queries.js';

export function SettingsPage({ server, isOwner }: { server: Server; isOwner: boolean }) {
  return (
    <>
      <div className="mb-8">
        <NotifyAbout kind="SERVER" targetId={server.id} />
      </div>
      {server.permissions.includes('MANAGE_SERVER') && <Details server={server} />}
      <div className="border-line mt-8 border-t pt-8 first:mt-0 first:border-0 first:pt-0">
        {isOwner ? (
          <Dialog
            trigger={<Button variant="danger">Delete server</Button>}
            title={`Delete ${server.name}?`}
            description="Its channels and everything in them are deleted for everybody. This can’t be undone."
          >
            <Delete server={server} />
          </Dialog>
        ) : (
          <div className="flex gap-3">
            <Confirm
              trigger={<Button variant="danger">Leave server</Button>}
              title={`Leave ${server.name}?`}
              description="You lose your roles here, and need an invitation to come back."
              action="Leave server"
              onConfirm={() => change(server.id, 'POST', `${serverPath(server.id)}/leave`)}
            />
            <Report
              target={{ type: 'SERVER', id: server.id }}
              title={`Report ${server.name}`}
              trigger={<Button variant="quiet">Report server</Button>}
            />
          </div>
        )}
      </div>
    </>
  );
}

function Details({ server }: { server: Server }) {
  const form = useForm(updateServerSchema, (body) =>
    change(server.id, 'PATCH', serverPath(server.id), body),
  );
  return (
    <>
      <PictureField
        name={server.name}
        picture={server.icon}
        purpose="SERVER_ICON"
        onChange={(fileId) => change(server.id, 'PUT', `${serverPath(server.id)}/icon`, { fileId })}
      />
      <Form form={form} submit="Save changes">
        <Field
          label="Name"
          name="name"
          autoComplete="off"
          defaultValue={server.name}
          error={form.errors['name']}
        />
        <Field
          label="Description"
          name="description"
          autoComplete="off"
          hint="People see it before they accept an invitation."
          defaultValue={server.description ?? ''}
          error={form.errors['description']}
        />
      </Form>
    </>
  );
}

function Delete({ server }: { server: Server }) {
  const form = useForm(confirmPasswordSchema, (body) =>
    change(server.id, 'POST', `${serverPath(server.id)}/delete`, body),
  );
  return (
    <Form form={form} submit="Delete server" variant="danger" actions={<Cancel />}>
      <Field
        label="Current password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        error={form.errors['currentPassword']}
      />
    </Form>
  );
}
