import { openPatient } from '../patientRoute';

/** Hasta adının geçtiği her yer: aynı çekmeceyi açar, kullanıcı bulunduğu ekranda kalır. */
export function PatientName({ id, name, tab }: { id: string; name: string; tab?: string }) {
  return (
    <button
      type="button"
      className="pname"
      onClick={(e) => {
        e.stopPropagation();
        openPatient(id, tab);
      }}
    >
      {name}
    </button>
  );
}
