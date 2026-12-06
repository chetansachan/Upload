import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../lib/api/client';
import { setSession } from '../../lib/api/auth';
import { problemMessage } from '../../lib/api/problem';
import { Button, Card, Input } from '../../design-system/components/ui';
import { PipelineDemo } from './PipelineDemo';
import styles from './auth.module.css';

const schema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200, 'Password is too long.'),
});

type Values = z.infer<typeof schema>;

export function RegisterPage() {
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  return (
    <div className={styles.auth}>
      <section className={styles.hero} aria-labelledby="auth-hero-title">
        <span className={styles.brandBadge}>Continuous Risk Intelligence</span>
        <h1 id="auth-hero-title" className={styles.heroTitle}>
          Verifiable asset processing and delivery pipeline.
        </h1>
        <p className={styles.heroCopy}>
          Create an account to stream uploads, inspect asynchronous security tasks, and generate verifiable signed links.
        </p>
        <PipelineDemo />
      </section>

      <section className={styles.panel}>
        <Card>
          <form
            onSubmit={handleSubmit(async (values) => {
              setProblem(null);
              try {
                const tokens = await api.register(values.email.trim(), values.password);
                setSession(tokens);
                navigate('/');
              } catch (error) {
                setProblem(error instanceof ApiError ? problemMessage(error.problem) : 'Could not create the account.');
              }
            })}
            noValidate
            className={styles.form}
          >
            <div className={styles.formHeader}>
              <h2 className={styles.formTitle}>Create workspace</h2>
              <p className="muted">Your files stay yours. Every route validates ownership and cryptographic tokens.</p>
            </div>

            {problem ? (
              <p className={styles.problem} role="alert">
                {problem}
              </p>
            ) : null}

            <Input
              label="Email"
              type="email"
              autoComplete="username"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Password"
              type="password"
              autoComplete="new-password"
              hint="At least 8 characters."
              error={errors.password?.message}
              {...register('password')}
            />
            <Button type="submit" variant="primary" fullWidth loading={isSubmitting}>
              Initialize workspace
            </Button>
            <p className="muted small">
              Already have an account? <Link to="/login">Sign in</Link>
            </p>
          </form>
        </Card>
      </section>
    </div>
  );
}
