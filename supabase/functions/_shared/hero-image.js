export const imageSource = "https://northwind-design-feedback.vercel.app/northwind-dashboard.jpg";
export const heroImageAttributes = {
  "data-feedback-hero-image":"",
  src:imageSource,
  alt:"Northwind analytics dashboard with an orange growth chart",
  width:"1250",
  height:"782",
  style:"display: block; margin-top: 28px; max-width: 100%; height: auto; border-radius: 10px;"
};

export function isHeroImage(operation) {
  return operation?.target === "hero" && operation.image === "northwind-dashboard";
}

export function heroImageMarkup(operation) {
  if (operation.target !== "hero" || operation.image !== "northwind-dashboard") {
    throw new Error("The bundled dashboard image belongs in the Northwind hero.");
  }
  return "<img" + Object.entries(heroImageAttributes).map(([name,value]) => ` ${name}="${value}"`).join("") + ">";
}
