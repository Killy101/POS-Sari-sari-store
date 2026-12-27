import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/store/useAuthStore';
import { hasPermission, type Permission } from '@/services/authService';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredPermission?: Permission;
}

export function ProtectedRoute({ children, requiredPermission }: ProtectedRouteProps) {
  const user = useAuthStore((s) => s.user);
  const sessionReady = useAuthStore((s) => s.sessionReady);

  if (!sessionReady) {
    return null;
  }

  if (!user || !user.isActive) {
    return <Navigate to="/login" replace />;
  }

  if (requiredPermission && !hasPermission(user, requiredPermission)) {
    const fallback = user.role === 'admin' ? '/dashboard' : '/pos';
    return <Navigate to={fallback} replace />;
  }

  return <>{children}</>;
}
