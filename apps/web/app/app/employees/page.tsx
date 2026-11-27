'use client';

import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

type Employee = { id: string; first_name: string; last_name: string; email: string; status: string; role: string };

export default function EmployeesPage() {
  const remote = useRemote<Employee[]>('employees');
  const [error, setError] = useState<string | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'employees', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password'), firstName: form.get('firstName'), lastName: form.get('lastName') }),
      });
      event.currentTarget.reset();
      remote.reload();
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The employee was not added.');
    }
  }

  async function setStatus(id: string, status: 'active' | 'disabled') {
    await api('staff', `employees/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    remote.reload();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <h1 className="font-display text-4xl">Employees</h1>
        <Status loading={remote.loading} error={remote.error} />
        <ul className="mt-4 space-y-3">
          {remote.data?.map((employee) => (
            <li key={employee.id} className="flex items-center justify-between rounded-3xl border border-line bg-card px-4 py-3">
              <div>
                <p className="font-medium">{employee.first_name} {employee.last_name}</p>
                <p className="text-sm text-muted">{employee.email} · {employee.role} · {employee.status}</p>
              </div>
              {employee.role === 'employee' ? <Button variant="secondary" onClick={() => setStatus(employee.id, employee.status === 'active' ? 'disabled' : 'active')}>{employee.status === 'active' ? 'Disable' : 'Enable'}</Button> : null}
            </li>
          ))}
        </ul>
      </div>
      <form onSubmit={create} className="space-y-3">
        <Field label="First name"><Input name="firstName" required /></Field>
        <Field label="Last name"><Input name="lastName" required /></Field>
        <Field label="Email"><Input name="email" type="email" required /></Field>
        <Field label="Temporary password"><Input name="password" type="password" minLength={10} required /></Field>
        {error ? <Notice>{error}</Notice> : null}
        <Button>Add employee</Button>
      </form>
    </div>
  );
}
