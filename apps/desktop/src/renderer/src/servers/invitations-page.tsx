import {
  createInvitationSchema,
  type Invitation,
  invitationSchema,
  type Server,
} from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Button } from '../components/button.js';
import { Form } from '../components/form.js';
import { Loadable } from '../components/loadable.js';
import { Select } from '../components/select.js';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { useForm } from '../lib/use-form.js';
import { change, invitationsQuery, serverPath } from './queries.js';

const optionalNumber = z.string().transform((value) => (value ? Number(value) : null));
const createForm = z
  .object({ expiresInHours: optionalNumber, maxUses: optionalNumber })
  .transform((values): z.input<typeof createInvitationSchema> => values)
  .pipe(createInvitationSchema);

export function InvitationsPage({ server }: { server: Server }) {
  const invitations = useQuery(invitationsQuery(server.id));
  const path = `${serverPath(server.id)}/invitations`;
  const form = useForm(createForm, async (body) => {
    await api({ method: 'POST', path, body, schema: invitationSchema });
    await queryClient.invalidateQueries(invitationsQuery(server.id));
  });
  const revoke = useMutation({
    mutationFn: (id: string) => change(server.id, 'DELETE', `${path}/${id}`),
  });
  return (
    <>
      <Form form={form} submit="Create invitation" className="mb-8">
        <div className="grid grid-cols-2 gap-4">
          <Select label="Works for" name="expiresInHours" defaultValue="168">
            <option value="1">1 hour</option>
            <option value="24">1 day</option>
            <option value="168">7 days</option>
            <option value="720">30 days</option>
            <option value="">Ever</option>
          </Select>
          <Select label="People who can use it" name="maxUses" defaultValue="">
            <option value="">Any number</option>
            <option value="1">1</option>
            <option value="10">10</option>
            <option value="100">100</option>
          </Select>
        </div>
      </Form>
      {revoke.isError && (
        <p role="alert" className="text-flare mb-3">
          {revoke.error.message}
        </p>
      )}
      <Loadable query={invitations} what="invitations">
        {(list) =>
          list.length === 0 ? (
            <p className="text-muted">No open invitations. Create one and send its code.</p>
          ) : (
            <ul aria-label="Open invitations" className="space-y-3">
              {list.map((invitation) => (
                <li key={invitation.id} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <code className="font-sans text-base font-semibold tracking-wide select-text">
                      {invitation.code}
                    </code>
                    <p className="text-muted text-xs">{describe(invitation)}</p>
                  </div>
                  <Button
                    variant="quiet"
                    disabled={revoke.isPending}
                    aria-label={`Revoke ${invitation.code}`}
                    onClick={() => {
                      revoke.mutate(invitation.id);
                    }}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Loadable>
    </>
  );
}

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

function describe({ createdBy, maxUses, useCount, expiresAt }: Invitation): string {
  const uses = maxUses === null ? `Used ${useCount} times` : `Used ${useCount} of ${maxUses} times`;
  const end = expiresAt ? `until ${date.format(new Date(expiresAt))}` : 'never expires';
  return `${uses}, ${end}${createdBy ? `, by ${createdBy}` : ''}`;
}
