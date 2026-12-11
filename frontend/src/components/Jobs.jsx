import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { ErrorBox } from './ui';

/** Poll a training job every 2 seconds until it completes or fails. */
export function useJob(onDone) {
  const [job, setJob] = useState(null);
  const active = job && ['queued', 'running'].includes(job.status);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(`/ml/jobs/${job._id}`);
        setJob(data);
        if (data.status === 'completed') onDone?.();
      } catch (e) {
        setJob({ ...job, retry: (job.retry || 0) + 1, message: e.message });
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [job]); // eslint-disable-line react-hooks/exhaustive-deps
  return { job, setJob, active };
}

export function JobProgress({ job }) {
  if (!job) return null;
  if (job.status === 'failed') return <ErrorBox message={job.message} />;
  if (job.status === 'completed') return <div className="alert ok">Training finished.</div>;
  return (
    <div className="progress" role="status">
      <div><span style={{ width: `${Math.max((job.progress || 0) * 100, 4)}%` }} /></div>
      <small>{job.message || 'Waiting to start'}</small>
    </div>
  );
}
