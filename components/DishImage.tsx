const TYPES = ["biryani", "dosa", "paneer", "chicken"];

export default function DishImage({ name }: { name: string }) {
  const type = TYPES.find((t) => name.toLowerCase().includes(t)) ?? "default";
  return (
    <img
      src={`/food/${type}.jpg`}
      alt=""
      className="h-12 w-12 shrink-0 rounded-lg object-cover"
    />
  );
}