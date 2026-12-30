import { type Client, clients } from "../api/records";
import { RecordList } from "../components/RecordList";

export function ClientsScreen() {
  return <RecordList section="clients" list={clients.list} details={contact} />;
}

function contact({ phone, email }: Client) {
  return (
    <>
      {phone && (
        <p>
          <bdi dir="ltr">{phone}</bdi>
        </p>
      )}
      {email && (
        <p>
          <bdi dir="ltr">{email}</bdi>
        </p>
      )}
    </>
  );
}
