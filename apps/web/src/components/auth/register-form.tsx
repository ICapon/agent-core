"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthCard, FieldError } from "@/components/auth/auth-card";
import { useAuth } from "@/lib/auth/auth-context";
import { registerSchema, type RegisterValues } from "@/lib/auth/schemas";
import { APP_HOME, safeNext } from "@/lib/auth/redirect";

export function RegisterForm() {
  const { register: registerUser } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await registerUser(values);
      router.replace(next);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear la cuenta");
    }
  });

  return (
    <AuthCard
      title="Crear cuenta"
      description="Empieza gratis; solo toma un minuto."
      footer={
        <>
          ¿Ya tienes cuenta?{" "}
          <Link href={next === APP_HOME ? "/login" : `/login?next=${encodeURIComponent(next)}`} className="text-fg underline underline-offset-4">
            Iniciar sesión
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="name" className="text-sm font-medium">Nombre</label>
          <Input id="name" autoComplete="name" aria-invalid={!!errors.name} aria-describedby="name-error" {...register("name")} />
          <FieldError id="name-error" message={errors.name?.message} />
        </div>
        <div className="space-y-2">
          <label htmlFor="email" className="text-sm font-medium">Correo</label>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby="email-error" {...register("email")} />
          <FieldError id="email-error" message={errors.email?.message} />
        </div>
        <div className="space-y-2">
          <label htmlFor="password" className="text-sm font-medium">Contraseña</label>
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby="password-error" {...register("password")} />
          <FieldError id="password-error" message={errors.password?.message} />
        </div>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Creando cuenta…" : "Crear cuenta"}
        </Button>
      </form>
    </AuthCard>
  );
}
