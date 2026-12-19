interface PlaceOption {
  id: string;
  name: string;
}

export function PlaceOptions({ places }: { places: readonly PlaceOption[] }) {
  return (
    <>
      {places.map((place) => (
        <option key={place.id} value={place.id}>
          {place.name}
        </option>
      ))}
    </>
  );
}
