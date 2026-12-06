import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../lib/api/client';
import { setSession } from '../../lib/api/auth';
import { problemMessage } from '../../lib/api/problem';
import { Button, Card, Input } from '../../design-system/components/ui';
import { PipelineDemo } from './PipelineDemo';
import styles from './auth.module.css';

const schema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

type Values = z.infer<typeof schema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [problem, setProblem] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const from = (location.state as { from?: string } | null)?.from ?? '/';

  return (
    <div className={styles.auth}>
      <section className={styles.hero} aria-labelledby="auth-hero-title">
        <span className={styles.brandBadge}>Continuous Risk Intelligence</span>
        <h1 id="auth-hero-title" className={styles.heroTitle}>
          Continuous Risk Intelligence. Streaming pipeline observability.
        </h1>
        <p className={styles.heroCopy}>
          Token-driven file integrity, live threat scans, automated variant generation, and verifiable signed delivery.
        </p>
        <PipelineDemo />
      </section>

      <section className={styles.panel}>
        <Card>
          <form
            onSubmit={handleSubmit(async (values) => {
              setProblem(null);
              try {
                const tokens = await api.login(values.email.trim(), values.password);
                setSession(tokens);
                navigate(from, { replace: true });
              } catch (error) {
                setProblem(error instanceof ApiError ? problemMessage(error.problem) : 'Could not sign in.');
              }
            })}
            noValidate
            className={styles.form}
          >
            <div className={styles.formHeader}>
              <h2 className={styles.formTitle}>Access Console</h2>
              <p className="muted">Sign in with your Continuous Risk Intelligence account.</p>
              <div className={styles.demoCredentials}>
                <span className="small muted">Quick autofill:</span>
                <button
                  type="button"
                  className={styles.credentialPill}
                  onClick={() => {
                    setValue('email', 'user@example.com');
                    setValue('password', 'password123');
                  }}
                >
                  user@example.com
                </button>
                <button
                  type="button"
                  className={styles.credentialPill}
                  onClick={() => {
                    setValue('email', 'admin@example.com');
                    setValue('password', 'password123');
                  }}
                >
                  admin@example.com
                </button>
              </div>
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
              autoComplete="current-password"
              error={errors.password?.message}
              {...register('password')}
            />
            <Button type="submit" variant="primary" fullWidth loading={isSubmitting}>
              Sign in to Console
            </Button>
            <p className="muted small">
              New here? <Link to="/register">Create an account</Link>
            </p>
          </form>
        </Card>
      </section>
    </div>
  );
}
